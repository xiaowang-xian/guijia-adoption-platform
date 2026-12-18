# 归家平台 Python 后端（本地版）

使用 FastAPI + SQLite 实现的独立后端，复用项目根目录的 `schema.sql`、`alter.sql`、真实动物种子和图片资源。前端在本地开发模式下通过 Vite 代理访问本服务；原 Tiana 云端分支仍保留。

## 1. 启动后端

要求 Python 3.11 及以上，当前开发环境使用 Python 3.13。

```powershell
cd C:\Users\24566\Doubao\chats\2026-12-14\new-chat\毕业设计产物\platform-online\server

python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m app.db_init
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

启动后访问：

- 健康检查：<http://127.0.0.1:8000/api/health>
- 接口文档：<http://127.0.0.1:8000/docs>
- 动物图片：`/static/...`，例如 <http://127.0.0.1:8000/static/animals/a01.jpg>

本地数据库默认位于 `../data/adoption_local.db`，已在 `.gitignore` 中忽略。

## 2. 启动前端联调

另开一个终端：

```powershell
cd C:\Users\24566\Doubao\chats\2026-12-14\new-chat\毕业设计产物\platform-online
npm install
npm run dev
```

Vite 会打开：

```text
http://127.0.0.1:5173/#/home
```

`vite.config.js` 已把 `/api` 和 `/static` 代理到 `http://127.0.0.1:8000`。本地联调入口是根路径 `index.html`；Tiana 线上组件构建仍以 `src/main.js` 为库入口，不受该 HTML 影响。

## 3. 演示账号

初始化时写入三个本地账号。登录弹窗底部可直接快捷登录，也可调用开发登录接口。

| user_id | 角色 | 昵称 |
|---|---|---|
| `demo-citizen` | `citizen` | 演示市民 |
| `demo-org` | `org` | 北京爱心救助站 |
| `demo-admin` | `admin` | 演示管理员 |

开发登录：

```http
POST /api/auth/dev-token
Content-Type: application/json

{"user_id":"demo-citizen"}
```

返回的 `access_token` 用于后续请求：

```http
Authorization: Bearer <token>
```

`ALLOW_DEV_LOGIN=false` 时关闭开发登录。当前 token 是后端自签 HMAC Token，适合本地演示和论文接口测试；正式上线前应替换为密码哈希登录、刷新令牌或统一身份认证。

## 4. 已实现接口

### 系统与鉴权

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| POST | `/api/auth/dev-token` | 本地开发登录，可自动创建演示用户 |
| POST | `/api/auth/register` | 市民或机构注册；机构注册进入审核队列 |
| GET | `/api/auth/me` | 当前登录用户 |

### 动物、档案与匹配

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/animals` | 动物列表，支持物种、城市、性别、绝育、免疫、体型、封窗和关键词筛选 |
| GET | `/api/animals/{id}` | 动物详情，未审核档案不公开 |
| POST | `/api/animals` | 机构提交动物发布，审核通过后上架 |
| GET | `/api/profile` | 获取当前市民领养档案 |
| PUT | `/api/profile` | 新增或更新领养档案，标签按 JSON 持久化 |
| GET | `/api/match` | 七维加权匹配、硬性过滤、维度分和推荐等级 |

### 领养申请

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/applications` | 市民提交申请，校验档案、重复在途申请和动物状态，并保存档案快照 |
| GET | `/api/applications/mine` | 我的申请，嵌套动物、申请人和档案信息 |
| GET | `/api/applications` | 机构/管理员查看申请列表 |
| POST | `/api/applications/{id}/transition` | 初审、面谈、家访、签约、领养、驳回等状态流转 |
| POST | `/api/applications/{id}/withdraw` | 市民撤回允许撤回的申请 |
| POST | `/api/applications/{id}/resubmit` | 驳回或撤回后重新提交 |

状态进入 `signing` 时动物变为 `reserved`，进入 `adopted` 时变为 `adopted`；驳回后恢复为 `available`。

### 机构、资讯、线索与通知

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/organizations` | 已审核机构列表 |
| GET | `/api/articles` | 科普和资讯列表 |
| GET | `/api/articles/{id}` | 文章详情 |
| GET | `/api/leads` | 救助线索列表 |
| POST | `/api/leads` | 市民提交救助线索 |
| POST | `/api/leads/{id}/claim` | 机构认领已通过线索 |
| GET | `/api/notifications` | 当前用户通知 |
| POST | `/api/notifications/{id}/read` | 单条通知已读 |
| POST | `/api/notifications/read-all` | 全部通知已读 |

### 审核与统计

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/reviews` | 管理员审核队列 |
| POST | `/api/reviews/{id}/decision` | 动物、线索、机构审核决策及状态联动 |
| GET | `/api/stats/overview` | 管理员统计看板 |
| GET | `/api/public/overview` | 首页公开统计，不要求登录 |

## 5. 测试

```powershell
cd C:\Users\24566\Doubao\chats\2026-12-14\new-chat\毕业设计产物\platform-online\server
.\.venv\Scripts\python.exe -m pytest -q
```

当前覆盖：

- 动物筛选、标签 JSON 序列化和未审核详情隔离；
- 领养档案保存、七维匹配结果；
- 领养申请前置校验、重复申请拦截和档案快照；
- 市民/机构/管理员权限边界；
- 申请初审流转、驳回原因校验、驳回后动物恢复；
- 线索提交、审核、机构认领和重复认领冲突；
- 机构注册、审核通过和角色更新；
- 公开统计接口。

最近一次结果：`8 passed`。

前端构建验证：

```powershell
cd C:\Users\24566\Doubao\chats\2026-12-14\new-chat\毕业设计产物\platform-online
npm run build
```

## 6. 本地演示主流程

1. 打开 `http://127.0.0.1:5173/#/home`。
2. 使用“演示市民”登录。
3. 进入“我的档案”，可点击示例档案后保存。
4. 进入“智能匹配”，查看七维评分和雷达图。
5. 从匹配结果或动物详情提交领养申请。
6. 退出后使用“演示救助站”登录，在“申请处理”中推进初审、面谈、家访、签约等状态。
7. 使用“演示管理员”登录，查看审核队列和统计看板。

## 7. Render 部署

仓库根目录已提供：

- `Dockerfile`：多阶段构建前端 `index.html` + FastAPI；
- `render.yaml`：Render Blueprint，免费 Web Service、健康检查和自动生成 `AUTH_SECRET`；
- `vite.web.config.js`：云端同源前端构建，产物输出到 `web-dist/`。

### 部署步骤

1. 将整个 `platform-online` 目录推送到 GitHub/GitLab 仓库。
2. 登录 Render，选择 **New → Blueprint**，连接该仓库并选择 `render.yaml`。
3. 实例类型选择 **Free**，确认环境变量后点击部署。
4. 首次部署会安装 Node/Python 依赖、构建前端、初始化 SQLite 种子库并启动 Uvicorn。
5. 部署完成后访问 Render 分配的 `https://<service>.onrender.com/`，接口文档位于 `/docs`。

也可以不使用 Blueprint，手动创建 Docker Web Service：

| 配置项 | 值 |
|---|---|
| Runtime | Docker |
| Docker Context | `.` |
| Health Check Path | `/api/health` |
| Start Command | 镜像内已配置，使用 `$PORT` |

必须保留的环境变量：

```text
ALLOW_DEV_LOGIN=true
CORS_ORIGINS=*
DATABASE_PATH=/data/adoption.db
WEB_DIST_DIR=/app/web-dist
AUTH_SECRET=<随机长字符串>
```

### 免费版数据限制

Render Free Web Service 会在 15 分钟无流量后休眠，下次冷启动约需 1 分钟；免费实例没有持久磁盘，重新部署、重启或休眠后，运行期间新增的申请、线索、通知和注册数据会丢失，数据库恢复为仓库种子数据。

因此当前 Render 免费版适合：

- 毕设答辩演示；
- 接口和页面走查；
- 不需要保留用户运行时数据的录屏。

若要保留真实申请数据，需要升级到支持持久磁盘的付费实例并挂载 `/data`，或把数据库迁移到 Render Postgres/MySQL。当前版本尚未完成 PostgreSQL 方言迁移，不能只通过修改 `DATABASE_PATH` 切换到外部数据库。

## 8. 云端部署前待补

1. 将 SQLite 迁移到 PostgreSQL/MySQL，或使用付费持久磁盘并配置备份；
2. 增加正式账号密码登录、密码哈希、刷新令牌和接口限流，生产环境关闭 `ALLOW_DEV_LOGIN`；
3. 增加图片上传、领养协议、回访记录和完整消息中心；
4. 补充自定义域名、HTTPS、CORS 白名单、日志监控和数据库备份；
5. 若前后端分域名部署，可单独发布 `web-dist/` 静态站点，并设置 `VITE_API_BASE=https://<api-domain>`。
