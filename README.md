# Party Game Prototype

7人ぐらいで遊べる同期型パーティーゲームサイトの第一段階です。現時点では、ログイン / 新規登録 / 仮ホーム / ログアウト / Firebase Realtime Database を使ったルーム作成・参加を実装しています。

## 使い方

1. `index.html` をブラウザで開く
2. 「新規登録」を押して、ユーザー名、パスワード、確認用パスワードを入力する
3. 登録後、仮ホーム画面に移動する
4. 「ルーム作成」を押すとルームコードが発行される
5. 別のブラウザやタブでログインし、「ルーム参加」からルームコードを入力する
6. 参加者一覧、準備OK、ホストのゲーム開始を確認する
7. ログアウト後、「ログイン状態を保持する」にチェックしてログインする
8. 次回アクセス時も同じ端末、同じブラウザなら自動ログインされる

## 仮ログインの注意点

このログインは身内用プロトタイプの仮ログインです。本番用ログインではありません。

- ユーザーデータは `localStorage` に保存されます
- パスワードは平文では保存せず、Web Crypto API の `PBKDF2-SHA-256` でハッシュ化しています
- ただし `localStorage` は利用者側で閲覧、編集、削除できます
- サーバー側の認証、認可、レート制限、監査ログはありません
- 実際に使っているパスワードは入力しないでください

本番寄りにする段階では、Firebase Auth / Supabase Auth などのサーバー側認証へ移行してください。`script.js` では保存処理、セッション処理、認証処理を分けているので、将来的には `authService` 周辺を差し替える想定です。

## Firebase Realtime Database

ルーム機能は Firebase Realtime Database を使います。Firebase SDK は CDN から読み込んでいるため、npm やビルド環境は不要です。

`script.js` の `firebaseConfig` に現在の Firebase 設定を入れています。Realtime Database は `asia-southeast1` リージョンのため、`databaseURL` は `https://party-8893d-default-rtdb.asia-southeast1.firebasedatabase.app` を使っています。Firebase Console の Realtime Database 画面に表示されるURLが違う場合は、それに合わせて修正してください。

現在のDB構造:

```text
rooms
  ROOMCODE
    code
    hostUserId
    hostName
    status: "waiting" | "playing" | "ended"
    maxPlayers
    createdAt
    players
      USERID
        name
        ready
        joinedAt
```

Firebase の `apiKey` や `appId` は本番秘密鍵ではありません。ただし、Realtime Database の Security Rules が緩いと誰でも読み書きできます。プロトタイプ確認用に一時的に使うなら、次のようなルールで動作確認できます。

```json
{
  "rules": {
    "rooms": {
      ".read": true,
      ".write": true
    }
  }
}
```

このルールは開発確認用です。本番や外部公開では使わないでください。正式運用では Firebase Auth を導入し、ログイン済みユーザーだけが自分の参加者データを書けるように制限してください。

## 動作確認

- 未入力のまま登録、ログインするとエラーが表示される
- 登録時にパスワードと確認用パスワードが違うとエラーが表示される
- 同じユーザー名で再登録するとエラーが表示される
- 登録済みユーザーでログインできる
- 間違ったパスワードではログインできない
- 「ログイン状態を保持する」にチェックしてログインすると、次回アクセス時にホーム画面が表示される
- チェックせずにログインした場合、リロード後はログイン画面に戻る
- ログアウトするとログイン画面に戻る
- ホストで「ルーム作成」を押すと4文字の英数字ルームコードが表示される
- 別タブまたは別ブラウザで「ルーム参加」からコードを入力すると参加できる
- 参加者一覧にユーザー名、ホスト表示、準備状態がリアルタイム反映される
- 「準備OK」を押すと自分の ready が true / false に切り替わる
- ホストだけ「ゲーム開始」ボタンが表示される
- 全員が準備OKになるまでゲーム開始ボタンは押せない
- ゲーム開始後、全員の画面に「ゲーム開始しました」と表示される
- ルームは最大7人まで参加できる

Web Crypto API が使えない環境では登録、ログインできません。その場合は HTTPS または `localhost` で開いてください。
