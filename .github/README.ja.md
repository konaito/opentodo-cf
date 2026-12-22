# opentodo-cf

[OpenTodo](https://github.com/OpenTodoApp/OpenTodo)を、自分のCloudflareアカウントで動かすためのforkです。サーバーもコンテナも使いません。画面は本家のWebアプリをほぼそのまま使い、サーバーの部分をCloudflare Workers、D1、Durable Objects、R2で書き直しています。

- **要るもの**は、ドメインを入れてあるCloudflareアカウント、[Bun](https://bun.sh)、Node.jsです。[全部の一覧](#要るもの)
- **費用**は、Cloudflareの料金です。無料プランで足りるかは測っていません。[内訳](#費用)
- **1人が1つ、自分のアカウントに入れます。** 誰でも使えるサービスにするものではありません

このforkは非公式です。OpenTodoの開発者ともCloudflareともVoidとも関係がなく、承認や支援も受けていません。本家の機能が全部動くわけでもありません。[制限](#制限)を先に読んでください。本家の説明は[本家のREADME](../README.md)にあります。

English: [README.md](README.md)

## できること

- タスク、プロジェクト、ノートなどを、本家と同じ画面で使います。端末ごとに写しを持つので、オフラインでも読み書きできます
- 変更はすぐ送り、ほかの端末の変更は30秒ごとに取りに行きます
- ファイルを添付できます。既定の上限は、1つ10MB、1人あたり合計100MBです
- プロジェクトとワークスペースを、同じ導入に入れる人と共有できます
- データをJSONで書き出せます
- Cloudflare Accessでログインします。Workerも、ログインした人とメールアドレスをもう一度確かめます
- [observation](https://github.com/konaito/observation)と[Yonabe](https://github.com/konaito/yonabe)を[つなぐ設定](#observationとyonabeをつなぐ)があります。無くても動きます

## 要るもの

| もの | 説明 |
| --- | --- |
| Cloudflareアカウント | Workers、D1、Durable Objects、R2を使います |
| そのアカウントにあるドメイン | `todo.example.com`のようなホスト名を付けます。DNSレコードがまだ無い名前を選んでください |
| Cloudflare Zero Trust | 無料プランは50人までです |
| [Bun](https://bun.sh)、Node.js 24以上、Git | Node.jsは画面のビルドに使います |

## 構成

```mermaid
flowchart LR
  B[ブラウザ] --> A[Cloudflare Access<br>ログイン]
  A --> W[Worker<br>ログインをもう一度確かめる]
  W --> S[画面のファイル]
  W --> D[(D1<br>利用者、共有)]
  W --> O[(Durable Objects<br>タスクと変更の記録)]
  W --> R[(R2<br>添付ファイル)]
```

[Void](https://void.cloud)でデプロイします。`worker/lib/settings.ts`が`worker/opentodo.config.json`をWorkerの構成に直します。詳しくは[CLOUDFLARE.md](../CLOUDFLARE.md)にあります。

## 導入

**この手順を、まっさらなアカウントで最初から最後まで試したことはまだありません。** 動いている本番は、D1とR2を先に手で作ってから始めました。止まったところがあればissueで知らせてください。

ログインを先に用意するため、最初のデプロイより前にCloudflare Accessを設定します。例の`todo.example.com`は、自分のホスト名に読み替えてください。デプロイが終わるまで、このホスト名をブラウザで開かないでください。先に開くと、手元のDNSが「この名前は無い」という答えを覚えることがあります。

### 1. コードを手元に置く

```sh
git clone https://github.com/konaito/opentodo-cf.git
cd opentodo-cf
npm ci --prefix web
cd worker
bun install
```

この先のコマンドは、`worker/`で打ちます。

### 2. Cloudflare Accessを前に置く

[Cloudflareのダッシュボード](https://dash.cloudflare.com/)で**Zero Trust**を開きます。初めてのときは、チーム名とプランを決めます。

1. **ログインの方法を決めます。** **Integrations** > **Identity providers**を見ます。メールで届くコードを使うなら、**One-time PIN**を足します
2. **デプロイ用のサービストークンを作ります。** **Access controls** > **Service credentials** > **Service Tokens**で作り、Client IDとClient Secretを控えます。Client Secretが表示されるのは1回だけです。`void deploy`は、新しい版が応答するかをこのトークンで確かめます
3. **ホスト名の全体を守ります。** **Access controls** > **Applications**で、self-hostedのアプリを作ります。`todo.example.com`を入れ、パスは空のままにします。方針は2つ付けます

   | Action | Include | 通すもの |
   | --- | --- | --- |
   | **Allow** | **Emails**に自分のアドレス | 自分 |
   | **Service Auth** | **Service Token**に2で作ったトークン | `void deploy` |

4. **AUDタグを写します。** アプリの設定の**Application Audience (AUD) Tag**です

### 3. R2のバケットを作る

ダッシュボードの**R2**で、`opentodo-blobs`という名前のバケットを作ります。公開はしません。次の手順で`name`を変えるなら、バケットの名前は`<name>-blobs`にします。

D1のデータベースは、最初のデプロイでVoidが作ります。

### 4. 設定を書く

`opentodo.config.example.json`を写して、`worker/opentodo.config.json`を作ります。最低限の形は次のとおりです。

```json
{
  "name": "opentodo",
  "accountId": "00000000000000000000000000000000",
  "domain": "todo.example.com",
  "access": {
    "teamDomain": "https://example.cloudflareaccess.com",
    "aud": "0000000000000000000000000000000000000000000000000000000000000000",
    "allowedEmails": ["you@example.com"]
  }
}
```

書いたら確かめます。足りない値、間違った値、例のまま残っている値があれば、その一覧を出して止まります。

```sh
bun run check:config
```

このファイルに秘密の値は入りません。Gitは無視します。キーの説明は[設定](#設定)にあります。

### 5. デプロイする

```sh
bunx void connect --platform cloudflare
export CF_ACCESS_CLIENT_ID='自分のClient ID'
export CF_ACCESS_CLIENT_SECRET='自分のClient Secret'
export CF_ACCESS_READINESS_ORIGIN=https://todo.example.com
bunx void deploy --platform cloudflare
```

画面をビルドし、D1を作って表を用意し、Workerを送り、ホスト名をつなぎます。

**`opentodo.config.json`と`void.lock.json`の控えを取ってください。** `void.lock.json`には、作られたデータベースのIDが入ります。どちらもGitが無視します。更新のときに要ります。

### 6. ログインが前にあることを確かめる

```sh
curl -i https://todo.example.com/
curl -i https://todo.example.com/api/v1/me
```

どちらも、自分のチームのAccessのログイン画面への302になるはずです。違うときは、Accessのアプリのホスト名とパスを見直してください。その後でブラウザで開き、ログインします。

## 設定

| キー | 要否 | 意味 |
| --- | --- | --- |
| `name` | 必須 | Workerの名前です。後で変えると、別のWorkerができます |
| `accountId` | 必須 | CloudflareのアカウントIDです |
| `domain` | 必須 | 手順2で守ったホスト名です。`https://`は付けません |
| `access.teamDomain` | 必須 | `https://<チーム名>.cloudflareaccess.com`です |
| `access.aud` | 必須 | AccessのアプリのAUDタグです |
| `access.allowedEmails` | 必須 | 使ってよい人のメールアドレスです。Accessを通っても、ここに無い人はWorkerが断ります。Accessの方針だけに任せるときは`"everyone"`と書きます |
| `database` | 任意 | D1の名前です。既定は`<name>-db`です |
| `databaseId` | 任意 | すでにあるD1を使うときのIDです |
| `bucket` | 任意 | R2のバケットの名前です。既定は`<name>-blobs`です |
| `connections.observationUrl` | 任意 | observationのURLです。Workerには`OBSERVATION_URL`として渡します |
| `connections.yonabeUrl` | 任意 | YonabeのURLです。Workerには`YONABE_URL`として渡します |
| `limits.attachmentBytes` | 任意 | 添付1つの上限のバイト数です |
| `limits.attachmentQuotaBytes` | 任意 | 1人あたりの添付の合計の上限のバイト数です |
| `limits.opsPerUser` | 任意 | 1人あたりの変更の記録の上限です。既定は50,000件です |
| `sourceUrl` | 任意 | 画面の「ソースコード」のリンクの先です。コードを変えて使うときに、自分のrepoのURLを書きます。既定はこのrepoです |
| `killSwitch` | 任意 | `true`にしてデプロイすると、書き込みを503で断ります。同期も止まります |

設定ファイルを別の場所に置くときは、環境変数`OPENTODO_CONFIG`にパスを書きます。設定を変えたら、[更新](#更新)と同じようにデプロイし直します。

### observationとYonabeをつなぐ

人の判断を待っている仕事を並べる画面のための設定です。画面は[#4](https://github.com/konaito/opentodo-cf/issues/4)で作っています。

- `connections.observationUrl`を書かなければ、画面はOpenTodoのタスクだけで動きます
- `connections.yonabeUrl`を書くと、タスクの文にあるそのURLのリンクが、会話を開くリンクになります
- どちらも`https://`で始まり、パスの無いURLにします

observationから読むには、Accessのサービストークンも要ります。値は設定ファイルに書かず、Workerの秘密の値として入れます。

```sh
bunx void secret put OBSERVATION_CLIENT_ID
bunx void secret put OBSERVATION_CLIENT_SECRET
```

どちらも、打つと値を聞かれます。手順5をしていないコンピューターでは、先に`bunx void connect --platform cloudflare`を打ちます。

observationの側では、`access.apiClientIds`にClient IDを足し、Accessの**Service Auth**の方針にもこのトークンを足します。

**OpenTodoに入れる人は全員、observationで承認を待っている仕事の中身を読めます。** 1人で使う前提の作りです。ほかの人も入れる導入では、つながないでください。

## 費用

Cloudflareの[Workers](https://developers.cloudflare.com/workers/platform/pricing/)、[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)、[D1](https://developers.cloudflare.com/d1/platform/pricing/)、[R2](https://developers.cloudflare.com/r2/pricing/)、[Zero Trust](https://www.cloudflare.com/plans/zero-trust-services/)のページにある、2026年12月時点の値です。

| | 無料プラン | Workers Paid |
| --- | --- | --- |
| 基本料金 | 0ドル | 月5ドルから |
| Workerの要求 | 1日10万件 | 月1,000万件まで込み |
| WorkerのCPU時間 | 要求1件に10ミリ秒 | 月3,000万ミリ秒まで込み |
| Durable Objectsの要求 | 1日10万件 | 月100万件まで込み |
| Durable Objectsの読んだ行と書いた行 | 1日500万行と10万行 | 月250億行と5,000万行まで込み |
| D1の読んだ行と書いた行 | 1日500万行と10万行 | 月250億行と5,000万行まで込み |
| R2 | 10GB、書き込み系100万回、読み取り系1,000万回が毎月0ドル | 同じ |
| Zero Trust | 50人まで0ドル | 同じ |

- 開いている画面1つが、30秒ごとに同期します。1日中開くと約2,880回です。計算した値で、請求で確かめた値ではありません
- 無料プランで足りるかは測っていません。特に、要求1件が10ミリ秒のCPU時間に収まるかは分かりません
- Durable ObjectsとD1には、支出を止める上限がありません。有料プランで使うなら、ダッシュボードで予算の通知を設定してください。届くのは通知だけで、使用は止まりません
- ドメインの料金は別です

## 更新

```sh
git pull
npm ci --prefix web
cd worker
bun install
export CF_ACCESS_CLIENT_ID='自分のClient ID'
export CF_ACCESS_CLIENT_SECRET='自分のClient Secret'
export CF_ACCESS_READINESS_ORIGIN=https://todo.example.com
bunx void deploy --platform cloudflare
```

別のコンピューターから更新するときは、先に`opentodo.config.json`と`void.lock.json`を`worker/`へ写してください。

前の版に戻すときは、`bunx void project rollback --platform cloudflare`を打ちます。D1とDurable Objectsの中身は戻りません。この戻し方は、このアプリではまだ試していません。

## 片付け

`void project delete`は、Cloudflareにあるものを消しません。残したいデータは、先に設定の画面から書き出してください。次の順に、ダッシュボードで手で消します。この手順もまだ試していません。

1. Workerを消します。Durable Objectsにあるタスクも一緒に消えます
2. D1のデータベースを消します
3. R2のバケットを空にしてから消します
4. Zero Trustで、Accessのアプリ、方針、サービストークンの順に消します
5. 手元のフォルダを消します

順番には理由があります。Accessを先に外すと、Workerを消すまでの間、守りがWorkerの確認だけになります。

## 制限

- 本家のサーバーの機能のうち、次は動きません。画面に項目が出ても、空か無効になります
  - 通知、メールのまとめ、自動の処理（ルールやルーティン）
  - カレンダーの同期、CalDAV、Webhook、GitHubなどのissueとの連携
  - APIトークン、MCP、AIのアシスタント、地図
  - パスキー、2段階認証、OIDC。ログインはCloudflare Accessが受け持ちます
- 本家のiPhoneとAndroidのアプリは、この版に対応していません。スマートフォンではブラウザで開きます
- Goサーバーの版からデータを移す道具はありません
- 要求の回数の制限がありません。Accessを通った人の使いすぎは止められません
- 自動で外へ送る処理、定期の処理、バックアップはありません。必要なら書き出してください
- 本家の更新は手で取り込みます。本家より遅れます

## 開発

```sh
cd worker
bun run stage:web
bun run dev
bun run typecheck
bun run test
```

`bun run dev`は、Cloudflareのアカウントも設定ファイルも無しで動きます。構成、テスト、本家の取り込み方は[CLOUDFLARE.md](../CLOUDFLARE.md)にあります。Workers版の不具合は[このrepoのissue](https://github.com/konaito/opentodo-cf/issues)に書いてください。本家には送らないでください。

## ライセンス

本家と同じ[AGPL-3.0](../LICENSE)です。元の著作権は、OpenTodoの作者と貢献者にあります。このforkで変えたのは、おもに`worker/`、`.github/`、`CLOUDFLARE.md`、`web/src`の一部です。変更は[Gitの履歴](https://github.com/konaito/opentodo-cf/commits/main)で見られます。

AGPL-3.0は、変えた版をネットワーク越しにほかの人に使わせるとき、その人が、動いている版のソースを受け取れるようにすることを求めます。コードを変えて、自分以外の人も使える形で動かすなら、変えたソースを公開し、その場所を利用者に示してください。条件の全文は[LICENSE](../LICENSE)の13条にあります。

画面の「ソースコード」のリンクは、https://github.com/konaito/opentodo-cf を開きます。変えた版を動かすときは、設定の`sourceUrl`に自分のソースの場所を書いてください。リンクの先が変わります。
