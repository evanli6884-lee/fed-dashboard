# 美联储政策观察

公开只读看板：[https://evanli6884-lee.github.io/fed-dashboard/](https://evanli6884-lee.github.io/fed-dashboard/)。由 GitHub Actions 每六小时使用美联储官方来源和 FRED 重建静态快照。发布包不包含本地数据库、智堡内容、个人推演和编辑记录。

在本机打开 [看板](http://127.0.0.1:8766/)。macOS 登录后由 launchd 启动服务，采集器约每 30 分钟运行一次。手动点页面右上角的 **更新数据** 可立即检查来源。

项目实际目录位于 `~/Library/Application Support/fed-dashboard`。原工作区的 `fed-dashboard` 软链接指向该目录。这使用户 LaunchAgent 能从系统后台启动，避开 macOS 对 Documents 的后台访问限制。数据存于 `data/fed.sqlite3`，监听地址为 `127.0.0.1`。

## 页面

- 核心追踪包括委员会、官员讲话、声明逐词对照、官员档案、鹰鸽指数和纪要。
- 研究包括投行预期、决策数据、市场定价、议息复盘和美元流动性。
- 管理页可设置指数参数、补录讲话、预测及概率快照，并恢复个人推演、指数设置和预测的历史版本。讲话弹窗可修订评分。委员会的个人推演可以按 SEP 期次和预测年保存，可单独填写来源说明。
- 顶部历史时点按北京时间输入。官方记录记录已知公开时间，后续更正记录发现时间。首次采集时缺少可验证发布日期的记录只从入库后生效。智堡非农示例含 2026 年 11 月 30 日的历史快照。历史覆盖受存档、可获得的版本和当前名单覆盖范围限制。

## 数据口径

- 官方会议、投票、当期 SEP 点位及理事会讲话来自美联储。纽约联储主席讲话也已独立接入。SEP 保留匿名档位，个人推演是独立情景。
- 自建指数以明确的收紧或宽松措辞为计分依据，支持人工修订，聚合时显示有可用评分的成员数。外部指数显示公开参考点和各自尺度。
- FRED 提供基础宏观、市场和资金数据。图表展示观测日期。联邦基金目标区间以 FOMC 声明为准。
- 智堡导入了当前研究样本、日历、几条美国宏观序列及一份历史非农版本。投行结构化预测使用人工核对过的研究内容。期货隐含概率可手工导入。
- 纪要量词统计显示原文出现次数。措辞本身的含义保持为定性描述。

## 启动和维护

新机器可将仓库克隆到 `~/Library/Application Support`。仓库包含源码和采集程序。本机 SQLite、智堡导入样本、日志和密钥各自在本机保存。

```sh
git clone https://github.com/evanli6884-lee/fed-dashboard.git "$HOME/Library/Application Support/fed-dashboard"
cd "$HOME/Library/Application Support/fed-dashboard"
```

安装本地依赖并登记 launchd。启动后采集器会填充官方数据，也可以立即手动执行下方的历史回补。

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python install_local.py
```

手动执行回补。

```sh
.venv/bin/python -m fed.update --backfill
```

本地后台接入智堡需要个人 API Key。将密钥存入 `~/.config/fed-dashboard/wisburg-token` 并将文件权限设为 600。下一次采集会从该文件读取。交互运行也可通过 `WISBURG_API_KEY` 环境变量接入。采集状态显示在数据管理页。

- 前端 `web/core.js` 管理核心追踪页面，`web/research.js` 管理研究与设置，`web/ui.js` 提供共享显示组件。
- `fed/sources.py`、`fed/wisburg.py` 提供来源适配器，`fed/store.py` 存储可追溯版本，`fed/analytics.py` 计算指数和比较文本。
- 服务和采集日志位于 `data/`。设置页可查看源级同步状态。新旧值通过 SQLite 版本记录保留。
