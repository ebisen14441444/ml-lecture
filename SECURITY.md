# Security Policy

このリポジトリは外部公開される静的教材サイトです。

## 公開前チェック

資料を追加・更新する前に、少なくとも次を確認してください。

- APIキー、アクセストークン、秘密鍵、Cookie、認証情報が含まれていないこと
- 個人情報、内部URL、非公開のSlack/traQ/Discord等のリンクが含まれていないこと
- 受講者名、メールアドレス、学籍番号、提出物などが含まれていないこと
- 外部スクリプトを追加する場合は、必要性と読み込み元を確認すること
- HTMLにフォームや任意の入力送信先を追加しないこと

## 推奨コマンド

```bash
rg -n "token|secret|password|passwd|api[_-]?key|private|BEGIN RSA|BEGIN OPENSSH|ghp_|github_pat_|sk-" .
```

検出結果には偽陽性も含まれますが、公開前に必ず確認してください。
