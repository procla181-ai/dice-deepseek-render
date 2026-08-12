# GitHub + Render 官网部署教程

## 一、把仓库上传到 GitHub

1. 解压交付的 `dice-deepseek-render-github.zip`。
2. 打开 [GitHub 新建仓库页面](https://github.com/new)。
3. Repository name 建议填写 `dice-deepseek-render`。
4. 建议选择 **Private**；不要勾选添加 README、`.gitignore` 或 License。
5. 点击 **Create repository**。
6. 在空仓库页面点击 **uploading an existing file**。
7. 把解压后 `dice-deepseek-render` 文件夹里面的所有内容拖入上传区域。必须看到根目录存在：
   - `server.js`
   - `package.json`
   - `render.yaml`
   - `public` 文件夹
   - `tests` 文件夹
8. Commit message 填写 `Initial Render deployment`，点击 **Commit changes**。

注意：不要把 ZIP 整包直接上传到仓库；Render 需要读取解压后的仓库文件。不要上传你的 DeepSeek API Key。

## 二、连接 Render 并部署

1. 打开 [Render 官网控制台](https://dashboard.render.com/)，注册或登录。
2. 建议选择 **Sign in with GitHub**，然后授权 Render 访问刚才的仓库。
3. 在 Render 控制台点击 **New +**，选择 **Blueprint**。
4. 选择 GitHub 中的 `dice-deepseek-render` 仓库，点击 **Connect**。
5. Render 会读取仓库根目录的 `render.yaml`，显示一个名为 `dice-deepseek-analysis` 的 Web Service。
6. 页面会要求填写两个保密环境变量：

   | Key | 填写内容 |
   | --- | --- |
   | `DEEPSEEK_API_KEY` | 你的 DeepSeek API Key，以 DeepSeek 开放平台实际创建的密钥为准 |
   | `APP_PASSWORD` | 你自己设置的网站访问密码，建议至少 12 位，不要与 API Key 相同 |

7. 确认 Instance Type 为 **Free**，然后点击 **Apply** 或 **Create Blueprint**。
8. 等待 Deploy 日志出现 **Live**。首次部署通常需要几分钟。
9. 点击 Render 提供的 `https://...onrender.com` 地址打开系统。
10. 在网页的 DeepSeek 区域输入第 6 步设置的 `APP_PASSWORD`，点击“保存密码”。看到“接口已连接”即可使用。

## 三、如果 Blueprint 页面没有要求填写密钥

1. 进入 Render 中的 `dice-deepseek-analysis` 服务。
2. 左侧打开 **Environment**。
3. 手动添加或检查：
   - `DEEPSEEK_API_KEY`
   - `APP_PASSWORD`
   - `ANALYSIS_RATE_LIMIT=30`
4. 保存后进入 **Manual Deploy**，选择 **Deploy latest commit**。

## 四、部署成功后的使用方式

1. 任何电脑都可以打开 Render 的网址，不需要安装 Python 或 Node.js。
2. 新浏览器第一次使用时，需要输入一次 `APP_PASSWORD`。
3. 数据库和每日记录保存在当前浏览器。换电脑时，请在旧电脑点击“下载最新数据库”，再到新电脑顶部导入该 Excel。
4. DeepSeek 充值余额和 API Key 跟 DeepSeek 账号走，不需要在新电脑重新充值。

## 五、免费版注意事项

- Render 免费 Web Service 连续 15 分钟没有访问会休眠；下次打开可能等待约一分钟。
- 免费服务的服务器本地磁盘不是长期存储，因此本项目不把数据库写进服务器磁盘，而是继续保存在浏览器并支持下载 Excel。
- 如果需要多台电脑自动共享同一份实时数据库，需要再接入长期数据库（例如付费 Render Postgres 或其他云数据库），这不是当前免费部署版的默认功能。

## 六、更新系统

以后修改 GitHub 默认分支中的文件并提交，Render 会自动重新部署。部署失败时，先打开 Render 服务的 **Logs**，检查是否缺少环境变量或启动命令。

## 七、常见错误

### 页面显示“接口已连接 · 未配置密钥”

进入 Render 服务的 **Environment**，检查 `DEEPSEEK_API_KEY` 是否存在并保存，然后手动重新部署。

### 页面显示“请输入访问密码”或“网站访问密码错误”

输入 Render 环境变量中的 `APP_PASSWORD`，不是 DeepSeek API Key。如果忘记密码，可在 Render 的 Environment 页面重新设置。

### Render 显示端口检测失败

确认仓库根目录使用本交付包中的 `server.js` 和 `render.yaml`。服务端会自动监听 Render 提供的 `PORT` 和 `0.0.0.0`。

### DeepSeek 返回 401

检查 `DEEPSEEK_API_KEY` 是否有效、是否粘贴了多余空格；必要时到 DeepSeek 开放平台重新创建密钥。

## 官方参考

- Render Web Service：https://render.com/docs/web-services
- Render Blueprint：https://render.com/docs/infrastructure-as-code
- Render Blueprint YAML：https://render.com/docs/blueprint-spec
- Render 免费服务说明：https://render.com/docs/free
- DeepSeek API：https://api-docs.deepseek.com/zh-cn/
