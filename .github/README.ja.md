# opentodo-cf

[OpenTodo](https://github.com/OpenTodoApp/OpenTodo)を、自分のCloudflareアカウントで動かすためのforkです。サーバーもコンテナも使いません。画面は本家のWebアプリをほぼそのまま使い、サーバーの部分をCloudflare Workers、D1、Durable Objects、R2で書き直しています。

- **要るもの**は、ドメインを入れてあるCloudflareアカウント、[Bun](https://bun.sh)、Node.jsです。[全部の一覧](#要るもの)
- **費用**は、Cloudflareの料金です。無料プランで足りるかは測っていません。[内訳](#費用)
- **1人が1つ、自分のアカウントに入れます。** 誰でも使えるサービスにするものではありません

このforkは非公式です。OpenTodoの開発者ともCloudflareともVoidとも関係がなく、承認や支援も受けていません。本家の機能が全部動くわけでもありません。[制限](#制限)を先に読んでください。本家の説明は[本家のREADME](../README.md)にあります。

English: [README.md](README.md)

## できること

- タスク、プロジェクト、ノートなどを、本家と同じ画面で使います。端末ごとに写しを持つので、オフラインでも読み書きできます
- 左の一覧では、終わりのある仕事を[プロジェクト](../docs/projects.md)に、経理や営業のように続いていく仕事を[業務領域](../docs/areas.md)に分けます
- 変更はすぐ送り、ほかの端末の変更は30秒ごとに取りに行きます
- ファイルを添付できます。既定の上限は、1つ10MB、1人あたり合計100MBです
- プロジェクトとワークスペースを、同じ導入に入れる人と共有できます
- データをJSONで書き出せます
- Cloudflare Accessでログインします。Workerも、ログインした人とメールアドレスをもう一度確かめます
- [AIエージェント用の鍵](#aiエージェントにタスクを足させる)を作れます。できるのは、タスクを足す、緊急にする、コメントを足すことだけです。設定するまでは使えません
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
| `access.agentClientIds` | 任意 | [AIエージェント](#aiエージェントにタスクを足させる)が使うAccessのサービストークンのClient IDです。書かなければ、どのエージェントも入れません |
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

### AIエージェントにタスクを足させる

人のログインを使わずに動くエージェントが、OpenTodoを使えるようにする設定です。エージェントにできるのは、タスクの一覧と1件を読む、プロジェクトとラベルの一覧を読む、タスクを作る、緊急にする、コメントを足すことだけです。編集、完了、復元、削除は、自分が作ったタスクでもできません。見えるのは、鍵を作った人に見えるものだけです。下の設定をしなければ、どのエージェントも入れません。

要求には次の2つが要ります。片方だけでは断ります。

- Accessのサービストークン。Cloudflare Accessを通るために使います
- エージェントごとの鍵。どのエージェントかを見分けます。鍵は画面で作り、サーバーはハッシュだけを持ちます

#### 用意する

1. **Zero Trust**の**Access controls** > **Service credentials** > **Service Tokens**で、エージェント用のトークンを作ります。`void deploy`やobservationのトークンは使い回さないでください。それを持つ人も、エージェントの鍵を使えるようになります
2. Accessのアプリの**Service Auth**の方針に、このトークンを足します。Accessのパスは開けないでください
3. `worker/opentodo.config.json`にClient IDを書き、[更新](#更新)と同じようにデプロイします

   ```json
   "access": {
     "agentClientIds": ["<CLIENT_ID>"]
   }
   ```

4. OpenTodoの**設定** > **AI** > **エージェントアカウント**で、**新しいエージェント**を選びます。続けて**新しいトークン**を選び、鍵を写します。鍵が見えるのは1回だけです

エージェントは、プログラムごとに1つ作ってください。どれが書いたかを見分けられ、1つだけ止められます。

#### 使う

```sh
export CF_ACCESS_CLIENT_ID='エージェント用のClient ID'
export CF_ACCESS_CLIENT_SECRET='そのClient Secret'
export OPENTODO_AGENT_KEY='otak_...'

agent() {
  curl -sS "https://todo.example.com/api/v1/agent/$1" \
    -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \
    -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \
    -H "X-OpenTodo-Agent-Key: $OPENTODO_AGENT_KEY" \
    -H "Content-Type: application/json" "${@:2}"
}

agent tasks
agent tasks -H "Idempotency-Key: backup-2026-12-23" -d '{"title":"バックアップを確かめる","priority":1}'
agent tasks/<TASK_ID>/urgent -X POST
agent tasks/<TASK_ID>/comments -d '{"body":"ディスクの使用率が91%です。"}'
```

| 要求 | すること |
| --- | --- |
| `GET tasks` | 未完了のタスクを新しい順に返します。`?urgent=true`、`?project_id=`、`?area_id=`、`?limit=`（100まで）、`?cursor=`を付けられます |
| `GET tasks/<id>` | 1件を、説明と新しいコメント50件まで付けて返します |
| `GET projects` | ID、名前、`kind`を返します。`kind`は、一番上にあってフローが業務領域のものが`area`、ほかは`project`です |
| `GET labels` | IDと名前を返します |
| `POST tasks` | タスクを作ります。`title`が要ります。`description`、`priority`（1から4）、`due`（`{"date":"2026-12-31","time":"09:00","tz":"Asia/Tokyo"}`）、`project_id`、`area_id`、`labels`（ID）も書けます |
| `POST tasks/<id>/urgent` | 優先度を1にします。エージェントからは戻せません |
| `POST tasks/<id>/comments` | `body`の文をコメントとして足します |

- 一覧は、1回の要求で200件まで調べます。返る件数が少ないときや0件のときも、`next`があれば続きがあります。`next`が`null`になるまで、`?cursor=<next>`を付けて呼んでください
- タスクの`area_id`は、そのタスクが入っている[業務領域](../docs/areas.md)です。無ければ`null`です。プロジェクトが業務領域かその下にあればその業務領域を、なければタスクに付けた業務領域を返します。サブタスクは親と同じ業務領域に入ります。`project_id`は保存した値のままなので、業務領域だけに入っているタスクでは業務領域のIDです
- `?area_id=`は、`area_id`がそのIDの未完了のタスクを、重複なく全部返します。`?project_id=`も付けると、両方に当たるタスクだけを返します。業務領域でないIDは400で断ります。下にあるプロジェクトが、アーカイブしたものも含めて200件を超える業務領域も400で断るので、`project_id`で絞ってください
- 64段より深い所にあるプロジェクトは、この口では業務領域に入っていないものとして扱います。画面には業務領域が出ます
- 作るときに`area_id`だけを書くと業務領域だけに、`project_id`も書くと両方に入ります。業務領域でないIDは400で断ります。`project_id`が別の業務領域かその下を指すときも400で断ります
- アーカイブしたプロジェクトやゴミ箱にあるプロジェクトのタスクも、未完了なら一覧に出ます。そのプロジェクトは業務領域の判定に使わないので、アーカイブした業務領域だけに入っているタスクの`area_id`は`null`です
- 作るときは`Idempotency-Key`を付けてください。同じ鍵と同じ中身なら、最初に作ったものを返すので、やり直しても2つできません。同じ鍵で中身が違えば409で断ります
- 上限は、エージェントごとに1分60回と書き込み1日200回、要求1件64KB、1人20エージェント、1エージェントに鍵5本です。回数を超えると429と`Retry-After`を返します
- エージェントの書き込みは、鍵を作った人の`limits.opsPerUser`にも数えます。1件作ると、書いた項目の数だけ増えます。変更の数が上限の8割に達すると、エージェントの書き込みは409の`limit_ops_total`で断り、残りを人のために空けます。上限を上げてデプロイすると、エージェントはまた書けます。共有プロジェクトの中の変更は、人の分もエージェントの分も数えません

#### 止める

エージェントの画面で、**取り消し**は鍵を1つ無効にし、**無効化**は再開するまでエージェントを止め、**削除**はエージェントを鍵ごと消します。どれも次の要求から効果があります。鍵には期限もあり、選ばなければ90日です。全部のエージェントを止めるには、`agentClientIds`を空にしてデプロイします。

作ったタスクとコメントは、エージェントの名前と一緒に残ります。

#### 知っておくこと

- [エンドツーエンド暗号化](../docs/e2ee.md)を使う人は、エージェントを使えません。サーバーがタスクを読めず、エージェントが足した文も暗号化されないためです。暗号化を始めると、すでにあるエージェントも止まります
- エージェントが人のタスクを緊急にすると、タスクの版の履歴に名前が出ます。アクティビティには「AI アシスタント」とだけ出ます
- 共有プロジェクトと自分だけの場所の間でタスクを移すと、写しができます。写しにはエージェントの名前が付きません
- エージェントの書いた文は、出どころが分かりません。別のAIに読ませるときも、知らない人からのメールと同じように扱ってください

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

- 本家の機能のうち、次はこの版のサーバーに無いので、画面に出しません。住所をじかに開くと、近いページへ移ります。口ごとの一覧は[worker/ENDPOINTS.md](../worker/ENDPOINTS.md)にあります
  - プッシュ通知、配信チャンネル、通知の一覧、メールのまとめ。リマインダーは、OpenTodoを開いている間だけ表示されます
  - ルーティン。すでにあるデータは消えず、書き出しにも残ります
  - AIのアシスタント、AIアプリ（MCP）、接続したアプリ、APIトークン、プロジェクトごとのエージェントの権限。[エージェント](#aiエージェントにタスクを足させる)は使えます
  - カレンダーの同期、カレンダーのフィード、CalDAV、Webhook、GitHubなどのissueとの連携、メールでの追加、地図
  - 取り込みと、MarkdownのZIPでの書き出し。JSONとCSVの書き出しは使えますが、書き出したファイルを戻す手段はありません
  - 公開リンク、招待リンク、タスクとメモの公開ページ。すでにアカウントがある人は、メールアドレスで追加できます
  - ワークスペースのグループと活動、端末にあるより古い活動、メモを見ているほかの人の表示、フォーム
  - パスワード、パスキー、2段階認証、連携したログイン、OIDC。ログインはCloudflare Accessが受け持ちます
  - エンドツーエンド暗号化を始めること。すでに使っているアカウントの設定は、今までのまま出します
  - プロフィール写真、サーバーと利用者を管理するページ
- 「サインアウト」と「すべての端末からサインアウト」は、[Cloudflareの文書](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/#log-out-as-a-user)によると、どちらも全部の端末と、同じAccessを使うほかのアプリのログインを20〜30秒で切ります。ほかの端末に残ったタスクの写しは消えません
- 端末を無くしたら、ログイン元のサービスでその人のアカウントを止め、**Zero Trust** > **Team & Resources** > **Users**の**Action** > **Revoke**でログインを取り消してください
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
