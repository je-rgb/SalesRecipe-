import { NextResponse } from 'next/server';
import {
  SYSTEM_PROMPT_GL12,
  preClassifyStatus,
  calculateDatesAndPeriods,
  verifyAndPopulateEvidence,
} from '@/lib/guideline';
import { getProducts, getAllClauses, getClauseById } from '@/lib/db';
import { searchSimilarChunks } from '@/lib/rag';
import { generateEmbedding } from '@/lib/embeddings';
import type { AnswerRequest, AnswerResponse, Clause } from '@/types/sales';

const CHAT_MODEL = process.env.CHAT_MODEL || 'gpt-6-luna';

export async function POST(req: Request) {
  try {
    const body: AnswerRequest = await req.json();
    const { question, consultProductId, lastProductId } = body;

    if (!question || !consultProductId) {
      return NextResponse.json(
        { error: 'question과 consultProductId가 필요합니다.' },
        { status: 400 }
      );
    }

    const products = getProducts();
    const clauses = getAllClauses();

    // 1. [GL-1.2 2-1] 상태 사전 판정 (심사 질문 -> 규칙 0 -> 규칙 1 -> 규칙 2)
    const preResult = preClassifyStatus({
      question,
      consultProductId,
      lastProductId,
      products,
      clauses,
    });

    if (preResult) {
      return NextResponse.json(preResult.response);
    }

    // 2. [GL-1.2 2-2] 날짜 및 기간 계산
    const dateCalculationBlock = calculateDatesAndPeriods(question);

    // 3. 상담 상품 조항 검색 (RAG)
    let chunks: Array<{
      clause_id: string | null;
      clause_no: string | null;
      doc_type: string | null;
      page_number: number | null;
      title: string | null;
      content: string;
    }> = [];

    const apiKey = process.env.OPENAI_API_KEY;
    if (apiKey) {
      try {
        const { embedding: queryEmbedding } = await generateEmbedding(question);
        const searchResults = await searchSimilarChunks(queryEmbedding, {
          productId: consultProductId,
          matchCount: 6,
          similarityThreshold: 0.25,
        });
        chunks = searchResults;
      } catch (embErr) {
        console.warn('임베딩/DB 검색 실패, 로컬 조항으로 대체합니다:', embErr);
      }
    }

    // DB 검색 결과가 없거나 실패한 경우 로컬 clauses.json에서 상담 상품 조항 가져오기
    if (chunks.length === 0) {
      const productClauses = clauses.filter((c) => c.productId === consultProductId);
      chunks = productClauses.slice(0, 6).map((c) => ({
        clause_id: c.clauseId,
        clause_no: c.clauseNo,
        doc_type: c.doc,
        page_number: c.page,
        title: c.title,
        content: c.text,
      }));
    }

    // 조항 발췌문 구성
    const clausesContext = chunks
      .map(
        (c) =>
          `[조항 ${c.clause_id ?? c.clause_no}]\n조항명: ${c.clause_no} (${c.title})\n문서: ${c.doc_type} | 페이지: ${c.page_number}p\ntext:\n${c.content.trim()}`
      )
      .join('\n\n');

    // 4. 모델 호출 (3장 시스템 프롬프트 GL-1.2 적용)
    let promptQuestionSection = `[질문]: "${question}"`;
    if (dateCalculationBlock) {
      promptQuestionSection += `\n\n${dateCalculationBlock}`;
    }

    const userPrompt = `[대상 상품]: ${consultProductId}
${promptQuestionSection}

[조항]:
${clausesContext}

위 [조항]에만 근거하여 지침에 맞게 단 하나의 JSON 객체로 답변하십시오.`;

    if (!apiKey) {
      // API Key가 없는 개발/오프라인 환경일 경우 로컬 백업 처리
      const firstClause = chunks[0];
      const fallbackEvidence = firstClause
        ? [
            {
              clauseId: firstClause.clause_id || '',
              quote: firstClause.content.split('. ')[0] || '',
            },
          ]
        : [];

      const { evidence, status } = verifyAndPopulateEvidence(
        fallbackEvidence,
        getClauseById,
        'success'
      );

      const consultProduct = products.find((p) => p.id === consultProductId);
      const fallbackResponse: AnswerResponse = {
        status,
        scopeReason: null,
        appliedProduct: consultProduct
          ? {
              id: consultProduct.id,
              name: consultProduct.name,
              baseDate: consultProduct.baseDate,
            }
          : null,
        info: `${consultProduct?.name ?? consultProductId} 약관에 따르면 해당 기준은 ${firstClause?.clause_no ?? '조항'}에서 규정하고 있습니다.`,
        conditions: '상세 지급 조건 및 예외 조항 원문 참조',
        evidence,
        unverified: '',
      };

      return NextResponse.json(fallbackResponse);
    }

    const aiRes = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: CHAT_MODEL,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT_GL12 },
          { role: 'user', content: userPrompt },
        ],
        response_format: { type: 'json_object' },
        temperature: 0,
      }),
    });

    if (!aiRes.ok) {
      const errData = await aiRes.json().catch(() => ({}));
      throw new Error(`OpenAI API 오류: ${errData.error?.message || aiRes.statusText}`);
    }

    const aiJson = await aiRes.json();
    const rawContent = aiJson.choices[0].message.content;
    const parsed = JSON.parse(rawContent);

    // 5. [GL-1.2 2-5] 인용 확인 및 [GL-1.2 2-4] 근거 칸 채우기
    const localClauseFinder = (id: string): Clause | undefined => {
      const fromDb = getClauseById(id);
      if (fromDb) return fromDb;
      const matchedChunk = chunks.find((c) => c.clause_id === id);
      if (matchedChunk) {
        return {
          clauseId: matchedChunk.clause_id || id,
          productId: consultProductId,
          doc: matchedChunk.doc_type || '',
          clauseNo: matchedChunk.clause_no || '',
          title: matchedChunk.title || '',
          page: matchedChunk.page_number || 1,
          text: matchedChunk.content,
        };
      }
      return undefined;
    };

    const { evidence: verifiedEvidence, status: finalStatus } =
      verifyAndPopulateEvidence(
        parsed.evidence,
        localClauseFinder,
        parsed.status || 'success'
      );

    const consultProduct = products.find((p) => p.id === consultProductId);
    const finalAppliedProduct =
      finalStatus === 'out_of_scope' || finalStatus === 'need_info'
        ? null
        : consultProduct
        ? {
            id: consultProduct.id,
            name: consultProduct.name,
            baseDate: consultProduct.baseDate,
          }
        : null;

    const finalResponse: AnswerResponse = {
      status: finalStatus,
      scopeReason: parsed.scopeReason || null,
      appliedProduct: finalAppliedProduct,
      info: parsed.info || null,
      conditions: parsed.conditions || '',
      evidence: verifiedEvidence,
      unverified: parsed.unverified || '',
    };

    return NextResponse.json(finalResponse);
  } catch (err: unknown) {
    console.error('Chat API Error:', err);
    return NextResponse.json(
      {
        status: 'error',
        scopeReason: null,
        appliedProduct: null,
        info: '답변 생성 중 오류가 발생했습니다.',
        conditions: '',
        evidence: [],
        unverified: err instanceof Error ? err.message : '알 수 없는 오류',
      },
      { status: 500 }
    );
  }
}
