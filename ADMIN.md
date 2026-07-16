# 管理画面

このリポジトリは private 前提です。招待メンバー向けの管理用情報です。

- ポータル: https://ml-lecture.com/
- 管理画面: https://ml-lecture.com/register-6f2a9c/
- 管理トークン: `0R60MQl1Zq6P5MqmJyIytZIS9sKwRRcd`

## 運用メモ

- `main` に push すると Cloudflare Pages の `ml-lecture-site` が自動デプロイします。
- 管理画面では講習会、講義、資料を登録・編集できます。
- 資料はファイルアップロードまたは URL 登録に対応しています。
- ポータルへのアクセスにはtraQ OAuthログインが必要です。
- 管理操作にはtraQログインと管理トークンの両方が必要です。
- 管理トークンを変更したい場合は、Cloudflare Pages project `ml-lecture-site` の production secret `ADMIN_TOKEN` を更新してください。
- アクセスログはD1の `access_logs` テーブルに保存されます。
- 最新ログは管理認証付きの `GET /api/access-logs?limit=100` でも取得できます。

## OAuth secrets

Cloudflare PagesのProduction secretsで管理します。

- `TRAQ_CLIENT_ID`
- `TRAQ_CLIENT_SECRET`
- `ACCESS_LOG_SALT`（任意。設定時のみ接続元IPの日次ハッシュを記録）

callback URLは `https://ml-lecture.com/api/auth/callback` です。traQのアクセストークンはD1へ保存しません。

## Cloudflare

- Pages project: `ml-lecture-site`
- Custom domain: `ml-lecture.com`
- D1 database: `ml-lecture-db`
- R2 bucket: `ml-lecture-materials`
