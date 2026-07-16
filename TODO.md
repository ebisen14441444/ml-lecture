# TODO

## portal site auth and material access logs

Status: implemented (2026-07-16)

目的:

- portal site に traQ OAuth/OIDC 認証を入れる。
- PDF/PPTX などの資料アクセスログをこちら側で保持する。
- 部外者による資料取得や無断転載リスクを下げる。

実装済み:

- traQ OAuth client を作成し、callback URL を登録する。
- Cloudflare Pages/Workers 側に OAuth callback を追加する。
- 管理画面だけでなく、資料ファイル取得にも traQ 認証を必須にする。
- R2 の資料ファイルを直接公開せず、認証付き API 経由で返す。
- アクセスログを D1 に保存する。
  - user id
  - username
  - material id
  - course id
  - lecture id
  - accessed at
  - user agent
  - ip hash
- 既存の静的資料もCloudflare Pages middlewareで認証必須にする。
- 外部URL資料も認証付きAPIを経由してアクセスログを残す。

残タスク:

- 必要なら `TRAQ_ALLOWED_GROUP_ID` を設定し、特定のtraQグループ所属者だけに制限する。
- 必要なら管理画面にアクセスログ一覧UIを追加する。
- アクセスログの保持期間と定期削除方針を決める。
- 必要なら既存の静的資料をR2へ移行する。

注意:

- traQ ID/password はこのサイトでは絶対に入力させない。
- OAuth client secret は GitHub に置かず、Cloudflare Secret に置く。
- traQアクセストークンは永続化せず、本人確認後に破棄する。
