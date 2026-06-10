# ml-lecture

機械学習講習会の資料を公開するためのリポジトリです。

## 公開ページ

Cloudflare Pages の `ml-lecture-site` で公開しています。

- 公開サイト: https://ml-lecture.com/
- 管理画面の URL とトークン: [ADMIN.md](ADMIN.md)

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

## 公開時の注意

- ルートのトップページは外部スクリプト、入力フォーム、トラッキングを使わない静的HTMLです。
- 資料を追加する前に、APIキー、アクセストークン、個人情報、非公開URLが含まれていないか確認してください。
- 元資料の著作権表示とライセンス表記は残してください。

## 2024年度資料について

2024年度資料は、東京工業大学デジタル創作同好会 traP Kaggle班が2024年に実施した「機械学習講習会」の資料をアーカイブしたものです。

元資料は Marp と almo によって作成されています。
