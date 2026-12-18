# PLAN: MCP で AI がゲームを作れるようにする

> **位置づけ**: へろコンを MCP（Model Context Protocol）サーバーとして公開し、
> AI クライアント（Muse / Cursor 等）がプロジェクト作成・編集・コンパイル・
> 実行確認までを自律的に回せるようにする構想の設計文書。
> 2026-12-18 にへろんの問い「mcpでAIがゲームを作れるようにすることは可能？」を受けて作成。
> 実装着手は未決定。本書は判断材料と段階計画を示す。

## コンセプト

AI が「作る → コンパイルする → 画面を見て確認する → 直す」のループを
人手を介さず回せることが核。へろコンは部品が揃っているため、このループを
そのまま MCP ツール群に写せる。

- 人間向けの入口は今まで通り Create（ブロック／テンプレート）
- AI 向けの入口は MCP（DSL コード中心）
- 成果物は同じ ProjectV3 JSON。AI が作ったプロジェクトを人が開いて
  ブロックでいじる、逆も可能にする

## 現状の部品（2026-12-18 時点の実コード）

| 部品 | 実体 | MCP での使い道 |
|---|---|---|
| プロジェクトモデル | `apps/web/src/projectV3.ts`（ProjectV3、serialize/parse/validate あり） | ツールの入出力そのもの |
| テンプレート生成 | `apps/web/src/createTemplates.ts`（`buildTemplateProjectV3`、全6種＋空＋サンプル、調整 tuning 付き） | `create_project` の土台 |
| ビルド経路 | `projectV3ToV2` → `buildProjectSource/Assets/Sequences` ＋ `buildBackgroundTilesFromV3` → `compile()`（`@js-nes/dsl-compiler`） | `compile_project`。エラーはそのまま AI へ返せる |
| エミュレータ | `packages/emulator-core`（`Nes.runFrame()`、PPU framebuffer 256×240 RGBA） | `run_frames`＋スクリーンショット（PNG 化して返す） |
| クラウド保存 | Private リポジトリ `herocon-data` の `projects/*.famijs.json`・`roms/*.nes`（Contents API、docs/08） | AI の成果物を人の倉庫へ置く |
| DSL 仕様 | `docs/03_DSL_SPEC.md` | MCP リソースとして AI に読ませる |

注意点（実コード由来）:

- テンプレート生成とビルド経路は `apps/web` 内にあり、Blockly
  （`blocks/blockEditor.ts` 等）を import している。ブロック種の埋め込み自体は
  DOM ガード済みで Node でも落ちないが、import 時に Blockly が読み込まれる。
  ヘッドレス実行には後述の切り出しが要る。
- ビルドの正本は現状 `legacyCode`（キャラ／シーンの DSL コード）。
  docs/09 の原則「正本は構造化データ＋Blockly、コードは中間」とは
  実装がずれている。MCP 設計はこの現実に合わせる（下記「整合ルール」）。

## アーキテクチャ案

### 第1段階: ローカル MCP サーバー（stdio）

リポジトリ内に小さな Node プログラムとして置く（例 `packages/mcp-server`）。
利用者の PC で動き、AI クライアントが子プロセスとして起動する標準形。

- 前提作業（Phase 0）: `apps/web` からヘッドレスで使える核を
  `packages/create-core`（仮称）へ切り出す。
  対象: projectV3 / createTemplates（ブロック種埋め込みを除く）/
  projectBuildV3 / projectBuild / projectBackground / gameKit /
  templateGraphics / soundSequence。
  ブロック種の埋め込みは web 側に残し、テンプレート生成時に
  フックで差し込む形にする（現行の DOM ガード方式の延長）。
  - 近道として、切り出さずに jsdom を立てて web のコードをそのまま
    import する手もある。試作の速さは上だが、依存が汚れるので
    本採用は切り出しを推奨。
- 保存先はまずローカルファイル（`*.famijs.json`）。へろコンの画面で
  開く経路（ファイル読み込み／クラウド保存へのアップロード）は既存のまま。
- 認証は不要（ローカル完結）。

### 第2段階: 実行確認ループの強化

- `run_frames`（入力列を与えて N フレーム実行）とスクリーンショット返却。
  AI が自分の作った画面を見て直せるようになる。
- コンパイルエラーの整形（行番号・対象キャラ／シーン名を付ける）。

### 第3段階: ホスティング版（Streamable HTTP）

Vercel 上に MCP エンドポイントを置き、誰の AI からでも接続できる形。

- 認証: GitHub OAuth（既存の Device Flow＋auth-relay の資産を流用検討）。
  保存先は利用者自身の `herocon-data` リポジトリ。
- ここまで来ると「AI に頼むとファミコンソフトが倉庫に入る」体験になる。
  公開範囲・悪用対策（レート制限、ROM サイズ上限）はこの段階で設計する。

## ツール設計（第1段階の最小セット）

| ツール | 入力 | 出力 | 備考 |
|---|---|---|---|
| `list_templates` | — | テンプレート一覧（id・名前・調整項目と選択肢） | 調整項目はウィザード定義から生成 |
| `create_project` | templateId, title, tuning?, mapperId? | projectId とプロジェクト要約 | ブロック種は付けない（コードのみ） |
| `get_project` | projectId | ProjectV3 JSON（または要約＋対象指定） | 大きいので要約＋部分取得を併設 |
| `set_character_code` | projectId, characterName, code | 更新結果（検証エラーがあればその場で返す） | DSL としてパース検証してから保存 |
| `set_scene_code` | projectId, sceneName, code | 同上 | |
| `add_character` | projectId, name, bitmap（ピクセル配列）, code | 追加結果 | ビットマップは 0–3 スロットの2次元配列で受ける |
| `set_bitmap` | projectId, bitmapName, pixels, palette? | 更新結果 | 画像ファイル入力は後続（変換は Phase A の資産） |
| `add_sound` | projectId, name, channel, note, duration / events | 追加結果 | 音階は 0–35 の範囲検証を入れる |
| `compile_project` | projectId | 成功: ROM サイズ等／失敗: エラー一覧 | ROM 本体はファイルへ書き出しパスを返す |
| `run_frames` | projectId, frames, inputs?（ボタン列） | スクリーンショット（PNG） | 第2段階 |
| `save_project` | projectId, path? | 保存先パス | ローカルファイル。第3段階で herocon-data 対応 |
| `list_projects` | — | 保存済み一覧 | |

あわせて MCP リソースとして次を公開し、AI が DSL を書けるようにする。

- DSL 仕様（docs/03 の要約版。全文は長すぎる可能性があるため
  「AI 向け DSL リファレンス」を別途起こす）
- テンプレートの実コード例（6種の生成コード。書き方の見本として最良）
- 制約一覧（音階 0–35、スプライト数、マッパー別容量の目安など）

## ブロックとコードの整合ルール（要決定）

AI は DSL コード（`legacyCode`）を編集する。ブロック種入りのキャラ／シーンは
ブロックエディタで編集するとコードがブロックから再生成されるため、
AI のコード編集とブロックが食い違うと、人の編集で AI の変更が消える。

案:

1. **コード編集でブロックを無効化する**（推奨）: MCP がコードを書いた
   キャラ／シーンの `behaviorBlocks` / `logicBlocks` を空にする。
   人がブロックエディタを開いたときは空（または既定）から始まるが、
   コード自体はビルドに使われ続けるので成果物は壊れない。
   「AI が触った部分はブロック表示に戻らない」ことを UI で示すのが望ましい。
2. ブロックを残し「コードが新しい」フラグを立てる。UI 側の分岐が増える。
3. コードからブロックを再生成する（逆変換）。理想だが実装量が大きい。
   DSL の部分集合（テンプレート相当）なら可能だが、汎用には無理がある。

第1段階は案1とし、将来案3を部分対応する余地を残す。

## 段階計画

- **Phase 0: 核の切り出し** — `packages/create-core` へヘッドレス部を移し、
  web 側はそれを import する形に。等価性テスト含め既存テスト全通過が条件。
  （近道の jsdom 方式を取る場合はこの段階を省略できるが、負債になる）
- **Phase 1: ローカル MCP 最小版** — 上記ツール表のうち
  list_templates / create_project / get_project / set_*_code /
  compile_project / save_project。Muse 等の実クライアントで
  「テンプレートから作って改造してコンパイル」まで通す。
- **Phase 2: 実行確認** — run_frames＋スクリーンショット、エラー整形、
  add_character / set_bitmap / add_sound。
- **Phase 3: ホスティング** — HTTP MCP＋GitHub 認証＋herocon-data 保存。
  公開可否はこの段階の手前で改めて判断。

## 未決事項

- ブロック整合ルールの最終決定（上記案1でよいか）
- AI 向け DSL リファレンスの粒度（docs/03 全文か要約か）
- プロジェクトの同定方法（ローカルではファイルパス＝ID で足りるか）
- ホスティング版をやるかどうか自体（第1〜2段階の手応え次第）
- 記事化の観点: 「AI にファミコンソフトを作らせた」は note の題材として強い。
  Phase 1 の時点で実測記事が書ける。
