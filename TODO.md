# TODO

## portal site auth and material access logs

目的:

- portal site に traQ OAuth/OIDC 認証を入れる。
- PDF/PPTX などの資料アクセスログをこちら側で保持する。
- 部外者による資料取得や無断転載リスクを下げる。

やること:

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
- 必要なら traQ の特定グループ所属チェックを追加する。

注意:

- traQ ID/password はこのサイトでは絶対に入力させない。
- OAuth client secret は GitHub に置かず、Cloudflare Secret に置く。
- 既存の静的 PDF/PPTX が public URL で直接取れないように整理する。
