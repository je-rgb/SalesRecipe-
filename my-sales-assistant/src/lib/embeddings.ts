import "server-only";

const OPENAI_EMBEDDING_MODEL = "text-embedding-3-small";
const EMBEDDING_DIMENSION = 1536;

export interface EmbeddingResponse {
  embedding: number[];
  tokenCount: number;
}

/**
 * OpenAI text-embedding-3-small 모델을 사용하여 단일 텍스트의 1536차원 임베딩 벡터 생성
 */
export async function generateEmbedding(text: string): Promise<EmbeddingResponse> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY 환경변수가 설정되지 않았습니다.");
  }

  const cleanText = text.replace(/\n+/g, " ").trim();
  if (!cleanText) {
    throw new Error("임베딩할 텍스트가 비어 있습니다.");
  }

  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: OPENAI_EMBEDDING_MODEL,
      input: cleanText,
      dimensions: EMBEDDING_DIMENSION,
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      `OpenAI Embedding API 오류 (${response.status}): ${
        errorData.error?.message || response.statusText
      }`
    );
  }

  const data = await response.json();
  const embedding = data.data?.[0]?.embedding as number[];
  const tokenCount = data.usage?.total_tokens ?? 0;

  return { embedding, tokenCount };
}

/**
 * 여러 텍스트를 한 번에 배치(Batch) 임베딩 생성
 */
export async function generateEmbeddingsBatch(
  texts: string[]
): Promise<{ embeddings: number[][]; totalTokens: number }> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY 환경변수가 설정되지 않았습니다.");
  }

  if (!texts.length) {
    return { embeddings: [], totalTokens: 0 };
  }

  const cleanTexts = texts.map((t) => t.replace(/\n+/g, " ").trim());

  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: OPENAI_EMBEDDING_MODEL,
      input: cleanTexts,
      dimensions: EMBEDDING_DIMENSION,
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      `OpenAI Embedding API 배치 오류 (${response.status}): ${
        errorData.error?.message || response.statusText
      }`
    );
  }

  const data = await response.json();
  const embeddings = data.data.map((d: any) => d.embedding as number[]);
  const totalTokens = data.usage?.total_tokens ?? 0;

  return { embeddings, totalTokens };
}
