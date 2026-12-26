# DEAR IZ 🎁

친구들이 보낸 편지(DEAR LETTER)와 색(IZ PALETTE)이 모여, 1월 1일 0시에 IZ MOMENTS로 열리는 연말 우체통.

## 1. Supabase 준비 (한 번만)
1. SQL Editor에 `supabase-schema.sql` 전체를 붙여 넣고 실행
   - **이전 버전 스키마를 이미 실행했다면** `supabase-migration-02-one-letter.sql`만 추가로 실행 (한 브라우저당 편지 한 통)
   - 관리자 패널·공지·IZ FRIENDS를 쓰려면 `supabase-migration-03-admin-friends.sql`도 실행
   - 그 다음 `supabase-migration-04-moderation.sql` 실행 (그룹·선물 끄기, 욕설 감지·차단, 사용자별 통계)
   - 그 다음 `supabase-migration-05-limits.sql` 실행 (우체통 200개·편지 1000통 제한, 1월 7일 닫기)
2. Authentication → Sign In / Providers → **Allow anonymous sign-ins** 켜기
   (선택) 같은 화면의 CAPTCHA 보호를 켜면 익명 계정 남발을 막을 수 있어요

## 2. Cloudflare Pages 배포
1. 이 폴더를 GitHub 저장소로 올리기
2. Cloudflare → Workers & Pages → Create → Pages → 저장소 연결
3. 빌드 설정
   - Framework preset: None (또는 Vite)
   - Build command: `npm run build`
   - Build output directory: `dist`
   - 환경변수 `NODE_VERSION` = `20`
4. 배포 후 Supabase → Authentication → URL Configuration의 Site URL에 배포 주소(예: https://dear-iz.pages.dev) 넣기

`functions/_middleware.js`는 자동으로 함께 배포돼요. 하는 일:
- 카카오톡·인스타 공유 미리보기 이미지 주소를 실제 도메인으로 바꿈
- `/to/우체통` 링크 미리보기 제목을 "Dear ○○ 🎁 DEAR IZ"로 바꿈
- 개인 우체통·IZ MOMENTS 페이지는 검색엔진에 노출 안 되게 noindex

## 3. 로컬 실행
```
npm install
npm run dev
```

## 테스트로 공개 화면 미리 보기
SQL Editor에서
```
update app_config set reveal_at = now() + interval '1 minute';
```
끝나면 반드시 되돌리기
```
update app_config set reveal_at = '2027-01-01 00:00:00+09';
```

## 구조
- `/` 홈: 우체통 만들기 → 내 우체통 (링크 공유, 도착 편지 수, 카운트다운)
- `/to/:slug` DEAR LETTER: 편지 + IZ PALETTE 12색 중 하나
- `/moments` IZ MOMENTS: 1월 1일부터, 만든 브라우저에서만. 가장 많이 받은 색이 나의 IZ 색

IZ PALETTE 색을 바꾸려면 `src/config.js`와 DB `iz_palette` 테이블을 함께 바꾸세요.

선물상자 아이콘·공유 이미지의 그림: Noto Emoji (Google, Apache 2.0)
글꼴: 그리운 프롬솔(그리운, 눈누 웹폰트 · 파일 수정/판매 금지), DM Serif Display(OFL), Pretendard(OFL)

## 한 브라우저당 편지 한 통
브라우저마다 무작위 기기 ID를 만들어 편지와 함께 저장하고, DB에서 (우체통, 기기 ID)가 겹치면 거절해요.
로그인이 없는 구조라 시크릿 창·다른 기기에서는 또 보낼 수 있어요.

## 관리자 패널 (오른쪽 위 ⚙️)
- 처음 비밀번호: `letters1234` → **들어가자마자 바꿔주세요** (이 저장소가 공개라면 누구나 처음 비밀번호를 볼 수 있어요)
- 보이는 것: 우체통 만든 사람 이름·만든 시각, 전체 숫자. 편지·색은 DB에서 아예 안 내보내요
- 공지 올리기/숨기기/삭제 (홈·IZ FRIENDS 맨 위에 최신 3개)
- 비밀번호는 DB에 해시로만 저장, 10분에 10번 틀리면 잠시 잠김

## ☰ 옆 메뉴
- 스킨: 기본(IZ PALETTE 색 공) · 크리스마스(오너먼트가 굴러다님) · 눈(눈이 내림). 브라우저마다 저장
- 이름 바꾸기: 내 우체통 이름, IZ FRIENDS 이름

## IZ FRIENDS
- 이름 정하면 친구 코드(6자리)가 생김 → 코드나 `/add/코드` 링크로 친구 신청
- 친구 목록에서 "편지 쓰기"를 누르면 친구 우체통(DEAR LETTER)으로 바로 이동
- 그룹·선물(쪽지) 기능은 04 SQL에서 꺼짐 (데이터는 남아 있음, 파일 맨 아래 주석을 풀면 완전 삭제)

## 욕설 감지 · 차단
- 편지(본문과 보낸 이름)에 욕설 목록의 단어가 있으면 관리자 화면 "알림"에 뜸. 헤더 ⚙️에도 빨간 숫자
- 띄어쓰기·숫자·기호는 빼고 비교 ("시 1 발" → "시발")
- 관리자는 편지 내용 없이 걸린 단어·보낸 이름·받는 우체통만 봄
- "차단 + 편지 지우기" / "차단만" / "넘기기". 차단은 보낸 브라우저 단위 (시크릿 창·다른 기기는 따로)
- 욕설 목록은 관리자 "설정"에서 더하고 뺄 수 있음

## 한도 · 일정
- 우체통 200개가 차면 새 우체통 만들기 막힘, 사이트 전체 편지 1000통이 차면 편지 보내기 막힘 (DB가 거절, 동시에 눌러도 안 넘침)
- 공개 2027-01-01 00:00, 닫힘 2027-01-07 00:00 (한국 시간). 닫히면 IZ MOMENTS·편지 읽기 끝
- 바꾸려면 SQL Editor에서:
  `update app_config set mailbox_limit = 200, letter_limit = 1000, close_at = '2027-01-07 00:00:00+09';`
  (7일 하루를 다 쓰고 닫으려면 close_at = '2027-01-08 00:00:00+09')
