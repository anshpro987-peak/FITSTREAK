# FITSTREAK Backend API Contracts

These contracts describe the implemented server routes. Supabase credentials are required for live execution.

All protected routes require:

```text
Authorization: Bearer <Supabase access_token>
```

The server obtains the current user ID from the Supabase access token. The frontend must not send `user_id` as an authorization value.

All JSON errors use:

```json
{
  "error": {
    "code": "error_code",
    "message": "Safe error message"
  }
}
```

## Authentication

### Signup

`POST /api/auth/signup`

Request:

```json
{
  "email": "person@example.com",
  "password": "minimum-8-character-password"
}
```

Success `201`:

```json
{
  "user": {
    "id": "uuid",
    "email": "person@example.com"
  },
  "session": null,
  "verification_required": true
}
```

If Supabase returns a session:

```json
{
  "user": { "id": "uuid", "email": "person@example.com" },
  "session": {
    "access_token": "token",
    "refresh_token": "token",
    "expires_at": 1234567890
  },
  "verification_required": false
}
```

Errors:

- `400 invalid_email`
- `400 invalid_password`
- `429 too_many_requests`
- `502 backend_unavailable`
- `503 backend_not_configured`

The server does not claim email delivery succeeded.

### Sign-in

`POST /api/auth/signin`

Request:

```json
{
  "email": "person@example.com",
  "password": "password"
}
```

Success `200`:

```json
{
  "user": { "id": "uuid", "email": "person@example.com" },
  "session": {
    "access_token": "token",
    "refresh_token": "token",
    "expires_at": 1234567890
  }
}
```

Errors:

- `400 invalid_email`
- `400 invalid_password`
- `401 Authentication or authorization failed`
- `429 too_many_requests`

### Session

`GET /api/auth/session`

Authentication required.

Success `200`:

```json
{
  "user": {
    "id": "uuid",
    "email": "person@example.com"
  }
}
```

### Refresh session

`POST /api/auth/session/refresh`

Request:

```json
{
  "refresh_token": "refresh-token"
}
```

Success `200`:

```json
{
  "user": { "id": "uuid", "email": "person@example.com" },
  "session": {
    "access_token": "token",
    "refresh_token": "token",
    "expires_at": 1234567890
  }
}
```

### Logout

`POST /api/auth/logout`

Authentication required.

Success `200`:

```json
{
  "logged_out": true
}
```

## OTP

### Request OTP

`POST /api/auth/otp/request`

Request:

```json
{
  "email": "person@example.com",
  "create_user": true
}
```

Success `200`:

```json
{
  "accepted": true,
  "delivery_not_verified": true,
  "cooldown_seconds": 60
}
```

The server does not claim that email delivery succeeded.

### Resend OTP

`POST /api/auth/otp/resend`

Same request and success shape as request.

When the server-side cooldown is active:

```json
{
  "error": {
    "code": "otp_cooldown",
    "message": "OTP resend cooldown is active."
  },
  "retry_after_seconds": 60
}
```

HTTP `429`.

### Verify OTP

`POST /api/auth/otp/verify`

Request:

```json
{
  "email": "person@example.com",
  "token": "123456"
}
```

Success `200`:

```json
{
  "user": { "id": "uuid", "email": "person@example.com" },
  "session": {
    "access_token": "token",
    "refresh_token": "token",
    "expires_at": 1234567890
  },
  "verified": true
}
```

Errors:

- `400 invalid_otp`
- `401 Authentication or authorization failed`
- `429 too_many_requests`

### Password recovery request

`POST /api/auth/recovery/request`

Request:

```json
{
  "email": "person@example.com"
}
```

Success `200`:

```json
{
  "accepted": true,
  "delivery_not_verified": true,
  "cooldown_seconds": 60
}
```

### Password recovery reset

`POST /api/auth/recovery/reset`

Request:

```json
{
  "email": "person@example.com",
  "token": "123456",
  "password": "new-password"
}
```

Success `200`:

```json
{
  "user": { "id": "uuid", "email": "person@example.com" },
  "session": {
    "access_token": "token",
    "refresh_token": "token",
    "expires_at": 1234567890
  }
}
```

## Profile

### Fetch profile

`GET /api/profile`

Authentication required.

Success `200`:

```json
{
  "id": "uuid",
  "display_name": "Test",
  "avatar_url": null,
  "timezone": "UTC",
  "created_at": "timestamp",
  "updated_at": "timestamp"
}
```

If no profile row exists, `null`.

### Update profile

`PATCH /api/profile`

Authentication required.

Request may contain:

```json
{
  "display_name": "Test",
  "avatar_url": null,
  "timezone": "UTC"
}
```

Unknown fields are rejected.

Success `200`:

```json
{
  "id": "uuid",
  "display_name": "Test",
  "avatar_url": null,
  "timezone": "UTC",
  "created_at": "timestamp",
  "updated_at": "timestamp"
}
```

## Activities

### List activities

`GET /api/activities?limit=25&offset=0&from=2026-05-01&to=2026-05-31&type=Walking`

Authentication required.

Success `200`:

```json
{
  "items": [
    {
      "id": "uuid",
      "user_id": "uuid",
      "date": "2026-05-10",
      "type": "Walking",
      "duration": 25,
      "energy": 3,
      "created_at": "timestamp",
      "updated_at": "timestamp"
    }
  ],
  "limit": 25,
  "offset": 0,
  "has_more": false
}
```

### Create activity

`POST /api/activities`

Authentication required.

Request:

```json
{
  "date": "2026-05-10",
  "type": "Walking",
  "duration": 25,
  "energy": 3
}
```

The server obtains `user_id` from the access token.

Success `200`:

```json
{
  "id": "uuid",
  "user_id": "uuid",
  "date": "2026-05-10",
  "type": "Walking",
  "duration": 25,
  "energy": 3,
  "created_at": "timestamp",
  "updated_at": "timestamp"
}
```

### Update activity

`PATCH /api/activities/{id}`

Authentication required.

Request:

```json
{
  "date": "2026-05-10",
  "type": "Walking",
  "duration": 30,
  "energy": 4
}
```

Success `200` returns the updated activity.

### Delete activity

`DELETE /api/activities/{id}`

Authentication required.

Success `200`:

```json
{
  "deleted": true
}
```

## Goals

### Fetch goal

`GET /api/goals`

Authentication required.

Success `200`:

```json
{
  "user_id": "uuid",
  "goal_minutes": 150,
  "created_at": "timestamp",
  "updated_at": "timestamp"
}
```

### Upsert goal

`PUT /api/goals`

Authentication required.

Request:

```json
{
  "goal_minutes": 150
}
```

Success `200` returns the goal row.

## Preferences

### Fetch preferences

`GET /api/preferences`

Authentication required.

Success `200`:

```json
{
  "user_id": "uuid",
  "plans": [],
  "challenge": null,
  "reminder": false,
  "created_at": "timestamp",
  "updated_at": "timestamp"
}
```

### Upsert preferences

`PUT /api/preferences`

Authentication required.

Request:

```json
{
  "plans": [],
  "challenge": null,
  "reminder": false
}
```

Success `200` returns the preferences row.

## Messaging

### List conversations

`GET /api/conversations?limit=25&offset=0`

Authentication required.

Success `200`:

```json
{
  "items": [
    {
      "id": "uuid",
      "title": "Conversation",
      "created_at": "timestamp",
      "updated_at": "timestamp",
      "role": "owner"
    }
  ],
  "limit": 25,
  "offset": 0,
  "has_more": false
}
```

### Create conversation

`POST /api/conversations`

Authentication required.

Request:

```json
{
  "title": "Conversation",
  "member_ids": ["uuid"]
}
```

Success `200`:

```json
{
  "conversation_id": "uuid"
}
```

The server obtains the current user ID from the access token. The current user is always added as owner.

### Add conversation member

`POST /api/conversations/{conversation_id}/members`

Authentication required.

Request:

```json
{
  "user_id": "uuid"
}
```

Success `200`:

```json
{
  "added": true
}
```

Authorization is enforced by the database function. Only owner/admin can add members.

### Remove conversation member

`DELETE /api/conversations/{conversation_id}/members/{member_id}`

Authentication required.

Success `200`:

```json
{
  "removed": true
}
```

A member may remove their own membership. Owner/admin may remove another member.

### Fetch messages

`GET /api/conversations/{conversation_id}/messages?limit=25&offset=0`

Authentication required.

Success `200`:

```json
{
  "items": [
    {
      "id": "uuid",
      "conversation_id": "uuid",
      "sender_id": "uuid",
      "client_message_id": "client-1",
      "body": "Hello",
      "created_at": "timestamp"
    }
  ],
  "limit": 25,
  "offset": 0,
  "has_more": false
}
```

### Send message

`POST /api/conversations/{conversation_id}/messages`

Authentication required.

Request:

```json
{
  "body": "Hello",
  "client_message_id": "client-1"
}
```

Success `200`:

```json
{
  "id": "uuid",
  "conversation_id": "uuid",
  "sender_id": "uuid",
  "client_message_id": "client-1",
  "body": "Hello",
  "created_at": "timestamp"
}
```

Duplicate `client_message_id` within the same conversation and sender is rejected by a database unique constraint.

## Not implemented yet

The following are not implemented or verified:

- Supabase credentials and live cloud database.
- Verified OTP email delivery.
- Real RLS test evidence with two independent accounts.
- Realtime messaging.
- Browser frontend auth/messenger integration.
- Production Cloudflare Turnstile credentials.
- Vercel deployment verification.
- Production Supabase SMTP and sending domain.

The server currently reports `backend_not_configured` until `SUPABASE_URL` and `SUPABASE_ANON_KEY` are supplied.
