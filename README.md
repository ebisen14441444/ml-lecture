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
- 資料には所属する講習会の非公開設定も適用します。`years/<年度>/` のファイルにも同じ判定を通します。
- PDF本体は非公開のR2 `ml-lecture-materials` に保存します。DBの `materials` が公開範囲・保存キーを管理し、`material_paths` が過去のPDF URLを対応付けます。旧URLも `/api/files/<id>` と同じ配信処理を通り、未登録・削除済みのPDFは404になります。
- 静的アーカイブと講習会の対応は、講習会のリンク先 `/years/<年度>/`（またはその `index.html`）、既存の `course-<年度>-ml` IDで指定します。対応する講習会がない年度は閲覧できません。年度の数字が同じだけでは対応付けません。
- 管理トークンはページを離れると破棄します。管理画面を再度開いた場合は入力し直してください。
- 旧Pagesドメインの登録済みリンクは、APIから返す際に `ml-lecture.com` へ統一します。外部サービスの公開範囲は、そのサービス側で管理してください。

### 本番反映

本番は非公開リポジトリ `ebisen14441444/ml-lecture-site` の `main` とCloudflare Pages `ml-lecture-site` です。CloudflareのGitHub連携が有効で、`main` へのpushで `npm run build` → `dist/` の自動デプロイが走ります。このチェックアウトでは `git push private HEAD:main` が本番へのpushです。`npm run deploy` は手動配布用です。公開リポジトリ `ml-lecture` には管理用コード・情報をpushしないでください。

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

## 資料の追加と過去PDFの保管

講習会の全回数は登録された講義数から自動で集計します。講習会登録時の回数入力は不要で、アーカイブ資料と共通補足資料は回数に含めません。

講習会の「講義番号の表示形式」は `第{n}回`（既定）、`epoch{n}`、`layer{n}` などに変更できます。`{n}` は講義の並び順に置き換わります。講義の「個別の表示名」を入力すると、その講義だけ表示形式を上書きします。この設定は管理画面と動的な講習会詳細ページに適用し、`years/` 内の既存HTML教材の表記は各ファイルで管理します。

この機能を本番へ反映する際は、コードのデプロイ前に `migrations/0008_lecture_numbering.sql` をD1へ適用してください。既存講習会の番号表記は `第{n}回` のまま維持します。

PDFなどの配布資料は管理画面で講義を選んでアップロードします。R2への保存とDBへの登録が行われ、Gitへのpushは不要です。過去のPDFは管理画面の各年度の「アーカイブ資料」で管理します。

`years/` に残したPDFは元資料の保管用です。PagesのビルドではPDFを除外するため、このファイルを編集・追加してpushするだけでは配信内容は変わりません。HTML・CSS・画像などのサイト変更は通常どおりGitの自動デプロイで反映します。

過去PDFの移行は `scripts/migrate_archive_pdfs.py` を使います。既定は読み取り専用の計画出力で、明示した実行オプションだけがR2とDBを変更します。R2へコピーしてSHA-256の一致を確認した後、DBの参照を一括で切り替えます。移行前の資料メタデータはローカルへ保存し、同時更新を検知した場合はDBを切り替えません。既存のseed SQLは再実行しないでください。

## 資料追加時の注意

- 資料を追加する前に、APIキー、アクセストークン、個人情報、非公開URLが含まれていないか確認してください。
- 元資料の著作権表示とライセンス表記は残してください。
- 外部URLとして登録した資料は、リンク先サービスでも適切な共有範囲を設定してください。

## 2024年度資料について

2024年度資料は、東京工業大学デジタル創作同好会 traP Kaggle班が2024年に実施した「機械学習講習会」の資料をアーカイブしたものです。

元資料は Marp と almo によって作成されています。
