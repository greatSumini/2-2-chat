# 데이터베이스 설계 문서

## 1. 개요

본 문서는 실시간 채팅 서비스의 데이터베이스 스키마 설계를 정의합니다. PostgreSQL과 Supabase를 기반으로 하며, PRD와 Userflow에 명시된 모든 기능을 지원합니다.

---

## 2. 데이터 플로우 개요

### 2.1 인증 플로우
```
[회원가입]
  → Supabase Auth (auth.users 테이블에 자동 생성)
  → user_profiles 테이블에 닉네임 저장

[로그인]
  → Supabase Auth 세션 생성
  → 세션 토큰 반환

[닉네임 수정]
  → user_profiles 테이블 업데이트
```

### 2.2 채팅방 플로우
```
[채팅방 생성]
  → chat_rooms 테이블에 신규 레코드 삽입
  → created_by에 현재 사용자 ID 저장

[채팅방 목록 조회]
  → chat_rooms 테이블 전체 조회
  → 각 채팅방의 최근 메시지 정보 조인 (messages 테이블)
  → 최근 메시지 시간 기준 정렬
```

### 2.3 메시지 플로우
```
[메시지 전송]
  → messages 테이블에 신규 레코드 삽입
  → message_type: 'text' 또는 'emoticon'
  → reply_to_message_id: 답장 대상 메시지 ID (선택)

[메시지 목록 조회]
  → messages 테이블 조회 (chat_room_id 기준)
  → user_profiles 테이블 조인 (발신자 정보)
  → 답장 대상 메시지 조인 (reply_to_message_id)
  → 좋아요 개수 및 내 좋아요 여부 조인 (message_likes 테이블)
  → created_at 기준 정렬
```

### 2.4 좋아요 플로우
```
[좋아요 추가]
  → message_likes 테이블에 레코드 삽입
  → (message_id, user_id) 조합으로 UNIQUE 제약 (중복 방지)

[좋아요 취소]
  → message_likes 테이블에서 레코드 삭제

[좋아요 개수 조회]
  → message_likes 테이블에서 message_id 기준 COUNT
  → 내 좋아요 여부: user_id 일치 여부 확인
```

### 2.5 메시지 삭제 플로우
```
[메시지 삭제 (단일/일괄)]
  → messages 테이블에서 해당 메시지 DELETE
  → ON DELETE CASCADE로 인해 관련 좋아요도 자동 삭제
  → 답장 대상 메시지 삭제 시 reply_to_message_id는 ON DELETE SET NULL로 처리
```

---

## 3. 데이터베이스 스키마

### 3.1 사용자 프로필 (user_profiles)

사용자의 닉네임 및 프로필 정보를 저장합니다. Supabase Auth의 `auth.users` 테이블과 1:1 관계를 가집니다.

| 컬럼명 | 타입 | 제약 조건 | 설명 |
|--------|------|-----------|------|
| id | uuid | PK, FK → auth.users(id) ON DELETE CASCADE | 사용자 ID (Supabase Auth) |
| nickname | varchar(20) | NOT NULL | 닉네임 (2~20자) |
| created_at | timestamptz | NOT NULL, DEFAULT NOW() | 생성 시간 |
| updated_at | timestamptz | NOT NULL, DEFAULT NOW() | 수정 시간 |

#### 인덱스
- `PRIMARY KEY (id)`

#### 트리거
- `updated_at` 자동 업데이트 트리거

#### 비고
- Supabase Auth 회원가입 시 자동으로 레코드 생성 (트리거 또는 서비스 로직)
- 닉네임은 사용자가 마이페이지에서 수정 가능

---

### 3.2 채팅방 (chat_rooms)

채팅방 정보를 저장합니다. 모든 사용자가 모든 채팅방에 접근 가능하므로, 참여자 테이블은 별도로 존재하지 않습니다.

| 컬럼명 | 타입 | 제약 조건 | 설명 |
|--------|------|-----------|------|
| id | uuid | PK, DEFAULT gen_random_uuid() | 채팅방 ID |
| name | varchar(50) | NOT NULL | 채팅방 이름 (1~50자) |
| created_by | uuid | NOT NULL, FK → user_profiles(id) ON DELETE SET NULL | 생성자 ID |
| created_at | timestamptz | NOT NULL, DEFAULT NOW() | 생성 시간 |
| updated_at | timestamptz | NOT NULL, DEFAULT NOW() | 수정 시간 |

#### 인덱스
- `PRIMARY KEY (id)`
- `INDEX idx_chat_rooms_created_at ON chat_rooms(created_at DESC)` (목록 조회 최적화)

#### 트리거
- `updated_at` 자동 업데이트 트리거

#### 비고
- 채팅방 삭제 기능은 현재 버전에서 제공하지 않음 (향후 확장 가능)
- `created_by`는 생성자 정보를 참조하지만, 생성자 삭제 시 NULL로 설정

---

### 3.3 메시지 (messages)

채팅방의 메시지를 저장합니다. 텍스트 메시지와 이모티콘 메시지 두 가지 유형을 지원합니다.

| 컬럼명 | 타입 | 제약 조건 | 설명 |
|--------|------|-----------|------|
| id | uuid | PK, DEFAULT gen_random_uuid() | 메시지 ID |
| chat_room_id | uuid | NOT NULL, FK → chat_rooms(id) ON DELETE CASCADE | 채팅방 ID |
| sender_id | uuid | NOT NULL, FK → user_profiles(id) ON DELETE CASCADE | 발신자 ID |
| message_type | varchar(20) | NOT NULL, CHECK (message_type IN ('text', 'emoticon')) | 메시지 유형 ('text', 'emoticon') |
| content | text | NULL | 메시지 내용 (텍스트 메시지인 경우, 1~1000자) |
| emoticon_id | varchar(50) | NULL | 이모티콘 ID (이모티콘 메시지인 경우) |
| reply_to_message_id | uuid | NULL, FK → messages(id) ON DELETE SET NULL | 답장 대상 메시지 ID |
| created_at | timestamptz | NOT NULL, DEFAULT NOW() | 생성 시간 |

#### 인덱스
- `PRIMARY KEY (id)`
- `INDEX idx_messages_chat_room_created ON messages(chat_room_id, created_at ASC)` (채팅방별 메시지 목록 조회 최적화)
- `INDEX idx_messages_sender_id ON messages(sender_id)` (발신자별 메시지 조회 최적화)
- `INDEX idx_messages_reply_to ON messages(reply_to_message_id)` (답장 관계 조회 최적화)

#### 제약 조건
- `CHECK ((message_type = 'text' AND content IS NOT NULL AND emoticon_id IS NULL) OR (message_type = 'emoticon' AND emoticon_id IS NOT NULL AND content IS NULL))`
  - 텍스트 메시지는 반드시 content를 가지고, emoticon_id는 NULL
  - 이모티콘 메시지는 반드시 emoticon_id를 가지고, content는 NULL

#### 비고
- 메시지 수정 기능은 제공하지 않음 (삭제만 가능)
- 답장 대상 메시지가 삭제되면 `reply_to_message_id`는 NULL로 설정되지만, 답장 메시지 자체는 유지됨
- 채팅방 삭제 시 관련 메시지도 모두 삭제 (CASCADE)
- 발신자 삭제 시 메시지도 삭제 (CASCADE) - 혹은 비즈니스 요구사항에 따라 SET NULL로 변경 가능

---

### 3.4 좋아요 (message_likes)

메시지에 대한 좋아요 정보를 저장합니다. 사용자는 각 메시지에 최대 1번만 좋아요할 수 있습니다.

| 컬럼명 | 타입 | 제약 조건 | 설명 |
|--------|------|-----------|------|
| id | uuid | PK, DEFAULT gen_random_uuid() | 좋아요 ID |
| message_id | uuid | NOT NULL, FK → messages(id) ON DELETE CASCADE | 메시지 ID |
| user_id | uuid | NOT NULL, FK → user_profiles(id) ON DELETE CASCADE | 사용자 ID |
| created_at | timestamptz | NOT NULL, DEFAULT NOW() | 생성 시간 |

#### 인덱스
- `PRIMARY KEY (id)`
- `UNIQUE INDEX idx_message_likes_unique ON message_likes(message_id, user_id)` (중복 좋아요 방지 + 조회 최적화)
- `INDEX idx_message_likes_message_id ON message_likes(message_id)` (메시지별 좋아요 개수 조회 최적화)
- `INDEX idx_message_likes_user_id ON message_likes(user_id)` (사용자별 좋아요 목록 조회 최적화)

#### 비고
- `(message_id, user_id)` 조합으로 UNIQUE 제약 조건을 두어 중복 좋아요 방지
- 메시지 삭제 시 관련 좋아요도 모두 삭제 (CASCADE)
- 사용자 삭제 시 관련 좋아요도 모두 삭제 (CASCADE)

---

## 4. 관계 다이어그램 (ERD)

```
┌─────────────────────┐
│   auth.users        │ (Supabase Auth)
│   (Supabase 관리)   │
└──────────┬──────────┘
           │
           │ 1:1
           │
           ▼
┌─────────────────────┐
│  user_profiles      │
├─────────────────────┤
│ id (PK, FK)         │◄──────────┐
│ nickname            │           │
│ created_at          │           │
│ updated_at          │           │
└──────────┬──────────┘           │
           │                      │
           │ 1:N                  │
           │                      │
           ▼                      │
┌─────────────────────┐           │
│  chat_rooms         │           │
├─────────────────────┤           │
│ id (PK)             │           │
│ name                │           │
│ created_by (FK)     │───────────┘
│ created_at          │
│ updated_at          │
└──────────┬──────────┘
           │
           │ 1:N
           │
           ▼
┌─────────────────────────┐
│  messages               │
├─────────────────────────┤
│ id (PK)                 │◄──────────┐
│ chat_room_id (FK)       │           │
│ sender_id (FK)          │───────────┼──────► user_profiles.id
│ message_type            │           │
│ content                 │           │
│ emoticon_id             │           │ self-reference
│ reply_to_message_id (FK)│───────────┘ (답장)
│ created_at              │
└──────────┬──────────────┘
           │
           │ 1:N
           │
           ▼
┌─────────────────────┐
│  message_likes      │
├─────────────────────┤
│ id (PK)             │
│ message_id (FK)     │
│ user_id (FK)        │──────► user_profiles.id
│ created_at          │
└─────────────────────┘
  UNIQUE(message_id, user_id)
```

---

## 5. 주요 쿼리 패턴

### 5.1 채팅방 목록 조회 (최근 메시지 포함)

```sql
SELECT
  cr.id,
  cr.name,
  cr.created_at,
  m.content AS last_message_content,
  m.message_type AS last_message_type,
  m.emoticon_id AS last_message_emoticon_id,
  m.created_at AS last_message_time,
  up.nickname AS last_message_sender
FROM chat_rooms cr
LEFT JOIN LATERAL (
  SELECT * FROM messages
  WHERE chat_room_id = cr.id
  ORDER BY created_at DESC
  LIMIT 1
) m ON true
LEFT JOIN user_profiles up ON m.sender_id = up.id
ORDER BY COALESCE(m.created_at, cr.created_at) DESC
LIMIT 100;
```

### 5.2 메시지 목록 조회 (답장 정보, 좋아요 포함)

```sql
SELECT
  m.id,
  m.message_type,
  m.content,
  m.emoticon_id,
  m.created_at,
  m.sender_id,
  sender.nickname AS sender_nickname,
  -- 답장 대상 메시지 정보
  m.reply_to_message_id,
  reply_msg.content AS reply_to_content,
  reply_msg.message_type AS reply_to_type,
  reply_msg.emoticon_id AS reply_to_emoticon_id,
  reply_sender.nickname AS reply_to_sender_nickname,
  -- 좋아요 정보
  COUNT(ml.id) AS like_count,
  BOOL_OR(ml.user_id = $current_user_id) AS is_liked_by_me
FROM messages m
INNER JOIN user_profiles sender ON m.sender_id = sender.id
LEFT JOIN messages reply_msg ON m.reply_to_message_id = reply_msg.id
LEFT JOIN user_profiles reply_sender ON reply_msg.sender_id = reply_sender.id
LEFT JOIN message_likes ml ON m.id = ml.message_id
WHERE m.chat_room_id = $chat_room_id
GROUP BY
  m.id,
  sender.id,
  reply_msg.id,
  reply_sender.id
ORDER BY m.created_at ASC;
```

### 5.3 메시지 전송 (텍스트)

```sql
INSERT INTO messages (
  chat_room_id,
  sender_id,
  message_type,
  content,
  reply_to_message_id
)
VALUES (
  $chat_room_id,
  $sender_id,
  'text',
  $content,
  $reply_to_message_id -- nullable
)
RETURNING *;
```

### 5.4 메시지 전송 (이모티콘)

```sql
INSERT INTO messages (
  chat_room_id,
  sender_id,
  message_type,
  emoticon_id,
  reply_to_message_id
)
VALUES (
  $chat_room_id,
  $sender_id,
  'emoticon',
  $emoticon_id,
  $reply_to_message_id -- nullable
)
RETURNING *;
```

### 5.5 좋아요 추가/취소 (토글)

```sql
-- 좋아요 추가
INSERT INTO message_likes (message_id, user_id)
VALUES ($message_id, $user_id)
ON CONFLICT (message_id, user_id) DO NOTHING
RETURNING *;

-- 좋아요 취소
DELETE FROM message_likes
WHERE message_id = $message_id AND user_id = $user_id
RETURNING *;
```

### 5.6 메시지 일괄 삭제

```sql
DELETE FROM messages
WHERE id = ANY($message_ids)
  AND sender_id = $current_user_id; -- 본인 메시지만 삭제 가능
```

---

## 6. 트리거 정의

### 6.1 updated_at 자동 업데이트 트리거

모든 테이블의 `updated_at` 컬럼을 자동으로 업데이트하는 공통 트리거 함수:

```sql
-- 트리거 함수 생성
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- user_profiles 테이블 트리거
CREATE TRIGGER update_user_profiles_updated_at
BEFORE UPDATE ON user_profiles
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();

-- chat_rooms 테이블 트리거
CREATE TRIGGER update_chat_rooms_updated_at
BEFORE UPDATE ON chat_rooms
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();
```

---

## 7. 보안 및 권한

### 7.1 Row Level Security (RLS)

**중요**: 프로젝트 가이드라인에 따라 **RLS는 사용하지 않습니다**. 모든 테이블에서 RLS를 비활성화합니다.

```sql
ALTER TABLE user_profiles DISABLE ROW LEVEL SECURITY;
ALTER TABLE chat_rooms DISABLE ROW LEVEL SECURITY;
ALTER TABLE messages DISABLE ROW LEVEL SECURITY;
ALTER TABLE message_likes DISABLE ROW LEVEL SECURITY;
```

### 7.2 권한 관리

모든 인증 및 권한 검증은 **백엔드 서비스 레이어(Hono)**에서 처리합니다:
- Supabase Auth 세션 검증
- 메시지 삭제 시 본인 여부 확인
- API 엔드포인트별 인증 미들웨어 적용

---

## 8. 성능 최적화

### 8.1 인덱싱 전략

- **채팅방 목록 조회**: `chat_rooms.created_at` 인덱스
- **메시지 목록 조회**: `(chat_room_id, created_at)` 복합 인덱스
- **답장 관계 조회**: `reply_to_message_id` 인덱스
- **좋아요 조회**: `(message_id, user_id)` 유니크 인덱스 (중복 방지 + 성능)

### 8.2 쿼리 최적화

- **LATERAL JOIN**: 채팅방별 최근 메시지 조회 시 효율적
- **GROUP BY + BOOL_OR**: 메시지별 좋아요 개수 및 내 좋아요 여부를 한 번에 조회
- **LEFT JOIN**: 답장 대상 메시지가 없는 경우에도 메시지 조회 가능

### 8.3 페이지네이션

- 메시지 목록: 50개 단위 무한 스크롤 또는 페이지네이션
- 채팅방 목록: 최대 100개까지 표시

---

## 9. 데이터 무결성

### 9.1 외래 키 제약 조건

- **ON DELETE CASCADE**:
  - `user_profiles` → `auth.users`: 사용자 삭제 시 프로필도 삭제
  - `messages` → `chat_rooms`: 채팅방 삭제 시 메시지도 삭제
  - `messages` → `user_profiles`: 발신자 삭제 시 메시지도 삭제
  - `message_likes` → `messages`: 메시지 삭제 시 좋아요도 삭제
  - `message_likes` → `user_profiles`: 사용자 삭제 시 좋아요도 삭제

- **ON DELETE SET NULL**:
  - `chat_rooms.created_by` → `user_profiles`: 생성자 삭제 시 NULL로 설정
  - `messages.reply_to_message_id` → `messages`: 답장 대상 메시지 삭제 시 NULL로 설정

### 9.2 CHECK 제약 조건

- `messages.message_type`: 'text' 또는 'emoticon'만 허용
- `messages`: 메시지 타입에 따라 content 또는 emoticon_id 중 하나만 NOT NULL

### 9.3 UNIQUE 제약 조건

- `message_likes(message_id, user_id)`: 중복 좋아요 방지

---

## 10. 확장성 고려사항

### 10.1 실시간 업데이트 (Supabase Realtime)

- `messages` 테이블에 Supabase Realtime 구독 활성화
- 새 메시지, 삭제, 좋아요 변경 시 실시간 UI 업데이트 가능
- 향후 Phase 3에서 구현 예정

### 10.2 향후 확장 가능 기능

- **읽음/안읽음 표시**: `message_read_status` 테이블 추가
- **채팅방 참여자 관리**: `chat_room_members` 테이블 추가 (비공개 채팅방)
- **파일 업로드**: `message_attachments` 테이블 추가
- **사용자 프로필 이미지**: `user_profiles.avatar_url` 컬럼 추가
- **이모티콘 관리**: `emoticons` 테이블 추가 (동적 이모티콘 관리)

---

## 11. 마이그레이션 파일 구조

마이그레이션 파일은 `/supabase/migrations/` 디렉토리에 순서대로 저장됩니다:

```
/supabase/migrations/
  0001_create_example_table.sql           (기존 예시 테이블)
  0002_create_user_profiles.sql           (사용자 프로필 테이블)
  0003_create_chat_rooms.sql              (채팅방 테이블)
  0004_create_messages.sql                (메시지 테이블)
  0005_create_message_likes.sql           (좋아요 테이블)
  0006_create_triggers_and_functions.sql  (트리거 및 함수)
```

각 마이그레이션 파일은 다음 원칙을 따릅니다:
- `CREATE TABLE IF NOT EXISTS` 사용 (멱등성 보장)
- 모든 외래 키 제약 조건 명시
- 필요한 인덱스 생성
- RLS 비활성화
- 적절한 주석 추가

---

## 12. 변경 이력

| 버전 | 날짜 | 작성자 | 변경 내용 |
|------|------|--------|-----------|
| 1.0 | 2025-10-20 | Claude Code | 초안 작성 |

---

**문서 종료**
