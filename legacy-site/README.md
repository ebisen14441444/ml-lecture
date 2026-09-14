# 旧 Pages サイトの移転用 Worker

このディレクトリは旧 `ml-lecture.pages.dev` 専用です。公開先は `public/`
だけで、教材・API・DB・R2・認証情報を含みません。Pages advanced mode の
`_worker.js` が全パスを処理し、同じパスとクエリを固定の
`https://ml-lecture.com` へ `302` で移転します。本文の配信やプロキシ取得は
行いません。`Cache-Control: no-store` により、移転設定を変更する際にも
ブラウザへ永続的なリダイレクトを残しません。

リポジトリ直下からの検証:

```sh
node --test tests/legacy-site.test.js
node node_modules/wrangler/bin/wrangler.js pages functions build \
  --project-directory legacy-site \
  --build-output-directory legacy-site/public \
  --build-metadata-path /tmp/ml-lecture-legacy-build-metadata.json \
  --outdir /tmp/ml-lecture-legacy-worker
```

配布時はこのディレクトリを作業ディレクトリにして、専用設定を読み込ませ、
`public/` を **旧プロジェクト `ml-lecture`** の production branch へ配布します。
主サイト用のルート設定や `dist/` を使わないでください。Pages の
`--config` 指定は非対応のため、`--cwd legacy-site` または作業ディレクトリの
切り替えを使います。主サイトのビルド対象にはこのディレクトリを追加しません。

これは最新デプロイの置き換えです。過去の hash URL と branch alias は別途
`*.ml-lecture.pages.dev` の Cloudflare Access で保護し、旧プロジェクトの
自動デプロイが移転設定を上書きしないようにします。

仕様: [Pages advanced mode](https://developers.cloudflare.com/pages/functions/advanced-mode/)、
[過去デプロイとAccess](https://developers.cloudflare.com/pages/configuration/preview-deployments/)。
