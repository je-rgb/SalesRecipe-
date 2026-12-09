import { NextResponse } from "next/server";

export async function GET() {
    const apiKeyExists = ! !process.env.OPENAI_API_KEY;

    return NextResponse.json({
        success: true,
        message: "서버 환경 변수 로드 완료!",
        // 보안을 위해 키 존재여부만 반환하고, 실제 키 값은 반환하지 않습니다.
        hasApiKey: apiKeyExists,
    });
}