# ml-lecture

traP 内向けに機械学習講習会の資料を提供するポータルサイトです。

## ポータル

Cloudflare Pages の `ml-lecture-site` で公開しています。

- サイト: https://ml-lecture.com/
- 管理画面の URL とトークン: [ADMIN.md](ADMIN.md)

ポータル、公開API、PDF/PPTXなどの資料はtraQ OAuthログイン必須です。管理APIはtraQログインに加えて管理トークンも要求します。

認証に使う `TRAQ_CLIENT_ID` と `TRAQ_CLIENT_SECRET` は、GitHubではなくCloudflare PagesのProduction secretsで管理します。

### 公開範囲と直接URL

- `public` はログイン済み利用者の一覧に表示します。`unlisted` は講習会一覧に表示せず、ログイン後に直接URLで閲覧できます。`private` は管理トークンも必要です。
- 資料には所属する講習会の非公開設定も適用します。`years/<年度>/` の静的ファイルにも同じ判定を通します。
- 静的アーカイブと講習会の対応は、講習会のリンク先 `/years/<年度>/`（またはその `index.html`）、既存の `course-<年度>-ml` IDで指定します。対応する講習会がない年度は閲覧できません。年度の数字が同じだけでは対応付けません。
- 管理トークンはページを離れると破棄します。管理画面を再度開いた場合は入力し直してください。
- 旧Pagesドメインの登録済みリンクは、APIから返す際に `ml-lecture.com` へ統一します。外部サービスの公開範囲は、そのサービス側で管理してください。

### 本番反映

本番は非公開リポジトリ `ebisen14441444/ml-lecture-site` の `main` とCloudflare Pages `ml-lecture-site` です。`npm run deploy` もこのプロジェクトの本番を明示して配布します。公開リポジトリ `ml-lecture` には管理用コード・情報をpushしないでください。

GitHub Actionsはテストとビルドのみを実行します。リポジトリ全体をGitHub Pagesへ配布すると認証を通らない別サイトを作ってしまうため、GitHub Pagesへの配布は行いません。

旧Cloudflare Pages `ml-lecture` には `legacy-site/` のリダイレクトだけを配布します。過去のデプロイURLは配布し直しても残るため、旧・現プロジェクトの `*.ml-lecture.pages.dev` と `*.ml-lecture-site.pages.dev` にCloudflare Accessを設定し、全パスを保護してください。旧プロジェクトのGit自動配布も無効にし、旧コードが再公開されないようにします。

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
