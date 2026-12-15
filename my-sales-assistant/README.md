# 세일즈 레시피

신입 보험설계사가 상담 중에 약관을 바로 확인하도록 돕는 챗봇입니다. 화면과 백엔드가 이 폴더 하나에 들어 있습니다.

- 처음 받았다면: 압축 파일로 받은 폴더는 `처음_읽어주세요.md`, git으로 받은 폴더는 `백엔드_공유_README.md` 2장
- 설정, 처리 순서, 주요 파일: `백엔드_공유_README.md`
- 백엔드 명세: `docs/spec_backend.md`
- 답변 지침: `docs/챗봇_답변지침_GL-1.3.md`

| 명령 | 하는 일 |
|---|---|
| `npm install` | 패키지 설치. 맥과 윈도우는 설치 파일이 다르므로 `node_modules`를 서로 복사하지 않습니다 |
| `npm run check` | Node 버전, 키, 검색 DB 점검. 외부 API는 부르지 않습니다 |
| `npm run dev` | 개발 서버(http://localhost:3000) |
| `npm test` | 단위 시험 |
| `npm run lint`, `npm run build` | 코드 검사, 빌드 |
| `npm run ingest` | 약관 다시 등록. 검색 DB가 있으면 하지 않아도 됩니다 |

검색 DB(`.data/pglite`)는 한 번에 프로그램 하나만 열 수 있습니다. `npm run check`와 `npm run ingest`는 개발 서버를 끄고 실행합니다.
