# ml-lecture

traP 内向けに機械学習講習会の資料を提供するポータルサイトです。

## ポータル

Cloudflare Pages の `ml-lecture-site` で公開しています。

- サイト: https://ml-lecture.com/
- 管理画面の URL とトークン: [ADMIN.md](ADMIN.md)

ポータル、公開API、PDF/PPTXなどの資料はtraQ OAuthログイン必須です。管理APIはtraQログインに加えて管理トークンも要求します。

認証に使う `TRAQ_CLIENT_ID` と `TRAQ_CLIENT_SECRET` は、GitHubではなくCloudflare PagesのProduction secretsで管理します。

## 構成

```text
.
├── index.html
├── assets/
│   └── site.css
└── years/
    ├── 2024/
    │   ├── index.html
    │   ├── slides.pdf
    │   ├── slides.md
    │   ├── ch01/
    │   ├── ...
    │   └── supplement/
    └── 2025/
        └── index.html
```

## 年度別資料の追加

新しい年度の資料は `years/<年度>/` に追加します。

例:

```text
years/2025/slides.pdf
years/2025/ch01/lecture.pdf
years/2025/ch02/lecture.pdf
```

年度ページのリンクを更新すると、トップページから辿れるようになります。

## 資料追加時の注意

- 資料を追加する前に、APIキー、アクセストークン、個人情報、非公開URLが含まれていないか確認してください。
- 元資料の著作権表示とライセンス表記は残してください。
- 外部URLとして登録した資料は、リンク先サービスでも適切な共有範囲を設定してください。

## 2024年度資料について

2024年度資料は、東京工業大学デジタル創作同好会 traP Kaggle班が2024年に実施した「機械学習講習会」の資料をアーカイブしたものです。

元資料は Marp と almo によって作成されています。
