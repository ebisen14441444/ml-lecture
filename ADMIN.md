# 管理画面

このリポジトリは private 前提です。招待メンバー向けの管理用情報です。

- 公開サイト: https://ml-lecture.com/
- 管理画面: https://ml-lecture.com/register-6f2a9c/
- 管理トークン: `0R60MQl1Zq6P5MqmJyIytZIS9sKwRRcd`

## 運用メモ

- `main` に push すると Cloudflare Pages の `ml-lecture-site` が自動デプロイします。
- 管理画面では講習会、講義、資料を登録・編集できます。
- 資料はファイルアップロードまたは URL 登録に対応しています。
- 管理トークンを変更したい場合は、Cloudflare Pages project `ml-lecture-site` の production secret `ADMIN_TOKEN` を更新してください。

## Cloudflare

- Pages project: `ml-lecture-site`
- Custom domain: `ml-lecture.com`
- D1 database: `ml-lecture-db`
- R2 bucket: `ml-lecture-materials`
