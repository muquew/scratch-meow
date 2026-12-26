# 上架准备 · Store setup

这里是上架各个商店要用的材料和步骤。文案在 `listing-zh.md`、`listing-en.md`，问卷答案在 `questionnaires.md`，截图和宣传图在 `screenshots/`（由 `scripts/store/shots.cjs` 从当前版本生成）。

## 共用信息

| 项目 | 内容 |
|---|---|
| 应用名 | 刮刮喵 / Scratch Meow |
| 包名 / Bundle ID | `com.guaguamiao.app`（安卓和苹果相同，上架后不能改） |
| 版本 | 1.0（安卓 versionCode 1） |
| 隐私政策网址 | https://muquew.github.io/scratch-meow/privacy.html |
| 支持网址 | https://github.com/muquew/scratch-meow/issues |
| 分类 | 游戏 › 休闲（Casual） |
| 最低系统 | Android 8.0（API 26）；iOS 16 |
| 价格 | 免费，无内购，无广告（以后加广告时要同步改隐私政策、数据安全表和隐私标签） |

## Google Play

1. **上传密钥（只做一次，务必备份）：** 在自己电脑上运行（需要装 JDK）：
   ```
   keytool -genkeypair -v -keystore scratch-meow-upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
   ```
   密钥文件和两个密码丢了就没法更新应用，存到安全的地方。**不要提交到仓库。**
2. **让 CI 打正式包：** 在 GitHub 仓库 Settings › Secrets and variables › Actions 里加 4 个 secret：
   - `ANDROID_KEYSTORE_BASE64`：密钥文件的 base64（macOS/Linux：`base64 -i scratch-meow-upload.jks`）
   - `ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`（上面是 `upload`）、`ANDROID_KEY_PASSWORD`
   之后每次推送，CI 的 android 任务会多出一个 `scratch-meow-release-aab` 附件，就是上传到 Play 的 .aab。
3. **Play 管理中心：** 创建应用 → 填 `listing-en.md`（英文为默认语言）和 `listing-zh.md`（加中文翻译）→ 上传截图和宣传图 → 按 `questionnaires.md` 填内容分级、数据安全、目标受众（13 岁以上，不加入 Families）、广告（无）→ 新建「封闭测试」轨道，上传 .aab，邀请 12 名测试者，连续 14 天后申请正式版。
4. 开启 Play 应用签名（Play App Signing，新应用默认开启）。

## Apple App Store

1. 用 Apple Developer App 以个人身份加入开发者计划（¥688/年）。
2. App Store Connect → 新建 App：Bundle ID `com.guaguamiao.app`，主要语言英语，加简体中文本地化。
3. **可用地区：取消「中国大陆」**（中国区需要版号和 ICP 备案）。
4. 按 `questionnaires.md` 填年龄分级（模拟博彩「频繁」→ 18+）和 App 隐私（不收集数据）。
5. 打包上传需要 Mac + Xcode：`npm run build && npx cap sync ios`，用 Xcode 打开 `ios/App/App.xcworkspace`，选自己的团队签名，Product › Archive 上传。
6. 审核备注写清楚：没有真钱；金币不能购买、不能提现；没有实物奖品；概率公开；所有内容打包在 App 里，可离线游玩（不是网页套壳）。

## 网页游戏站

- **itch.io**：新建项目 → Kind of project: HTML → 上传 `npm run build` 生成的 `dist` 文件夹打成的 zip（`index.html` 在 zip 第一层）→ 勾选 "This file will be played in the browser"，视口 412×915，勾选 mobile friendly。
- **CrazyGames**：先走 Basic Launch（不需要 SDK）。要求英文界面，内容审核按 PEGI 12，可能会因模拟刮卡被限定年龄或拒绝。
- **TapTap**：H5 小游戏上传同样的 zip；没有版号时只能以测试、试玩形式出现。
