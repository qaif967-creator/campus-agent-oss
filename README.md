# 小獬 · Campus Agent

> 面向高校在校生的开源、隐私优先（Local-First）AI 学业助理。  
> **个人教务课表、成绩、考试与密码只留手机本地，绝不上云；绝不破解验证码，绝不代抢课。**

[![License: MIT](https://img.shields.io/badge/License-MIT-B23A2E.svg)](LICENSE)
[![Expo 52](https://img.shields.io/badge/Expo-52-1F2937.svg)](client/)
[![FastAPI](https://img.shields.io/badge/Cloud-FastAPI-009688.svg)](cloud/)
[![PRs Welcome](https://img.shields.io/badge/PRs-Welcome-B23A2E.svg)](ADAPT_YOUR_SCHOOL.md)

<!-- 建议在此处放一张 3 屏合一的精修展示图或 15 秒操作 GIF -->
<!-- ![Campus Agent Preview](docs/assets/preview.png) -->

## 为什么做这个项目？

很多高校并没有顺手的官方校园 App：查课表、看空教室、翻几十页的学生手册与教务制度、期末对着 PDF 讲义刷题，往往要在好几个网页和群文件之间来回切换。

**小獬（Campus Agent）** 最初由零代码背景的在校生借助 AI 打造，现在以 **MIT 协议** 开源，希望每个学校的同学都能在 **15 分钟内** 改出适配自己学校的校园学业助理，并一起维护全国高校适配器生态。

## 核心功能

- **AI 首页对话（BYO-API 真流式）**：支持任意 OpenAI 兼容接口（DeepSeek / 通义千问 / GLM / OpenAI 等），提问时自动检索本地课表、成绩、考试安排、已导入讲义与学校公开制度，脱敏后流式回答。
- **只读教务同步（本地安全区）**：通过内置 WebView 由学生本人登录教务，只读同步课表、成绩、学分、考试安排与今明空教室；支持统一身份认证同窗跳转，遇验证码/滑块交本人完成。
- **期末资料闭环与 4 选 1 刷题**：直接导入课程 PDF / PPT / Word / TXT，自动提取考点与原题，一键生成 4 选 1 选择题、解析与离线错题本。
- **极简「公文纸 × 朱砂红」视觉体系**：克制清爽的 3 Tab 结构（助手 / 今日 / 资料库），支持自定义学校印章字与主题色。

## 隐私与合规红线（绝不妥协）

1. **个人数据 100% 留本地**：成绩、课表、考试、Cookie 与教务账号仅存于用户手机本地（SQLite / SecureStore），云端绝不落库、绝不代登教务。
2. **只读不写**：绝不破解验证码/滑块，绝不代学生执行选课、抢课、退课、学籍申请等任何写操作。
3. **云端只放公开信息**：可选的 `cloud/` 服务仅承载学校公开制度文档、公告与采集规则热更新。

## 已适配高校（欢迎提 PR 加入你的学校）

| 学校 | 教务系统 | 配置目录 | 状态 |
| :--- | :--- | :--- | :--- |
| 西南政法大学（SWUPL） | 正方（ZFSoft `jwglxt`） | `schools/swupl/` | ✅ 已实测跑通 |
| *你的学校* | 正方 / 强智 / 树维 / 其他 | `schools/_template/` | 🤝 招募维护者 → [15 分钟适配指南](ADAPT_YOUR_SCHOOL.md) |

## 快速开始

### 1. 配置环境变量
```bash
# 客户端（配置你自己的 OpenAI 兼容 AI 接口）
cp client/.env.example client/.env.local
```

### 2. 启动移动端（Expo 52 + React Native）
```bash
cd client
npm install
npx expo start
```

### 3. （可选）启动公共资料云服务（FastAPI）
```bash
cp cloud/.env.example cloud/.env
pip install -r requirements.txt
uvicorn cloud.main:app --host 127.0.0.1 --port 8011
```

## 目录结构

```text
campus-agent/
├── schools/                 # 多高校配置目录（新增学校改这里即可）
│   ├── swupl/               # 西南政法大学参考配置
│   └── _template/           # 新高校空白配置模板
├── client/                  # Expo 52 + React Native 移动端
│   └── src/config/          # 读取当前生效的学校配置
├── cloud/                   # 可选：公开制度/规则热更新 FastAPI 服务
├── data/kb/docs/            # 公开制度文档示例（可替换为本校文档）
├── ADAPT_YOUR_SCHOOL.md     # 15 分钟适配你自己的学校教程
├── CONTRIBUTING.md          # 社区贡献与 PR 规范
└── LICENSE                  # MIT License
```

## 开源共建

非常欢迎各高校同学通过 PR 贡献你所在学校的 `schools/<school_id>/` 配置包或教务适配器！请先阅读 [适配指南](ADAPT_YOUR_SCHOOL.md) 与 [贡献规范](CONTRIBUTING.md)。

## License

本项目采用 [MIT License](LICENSE) 开源，你可以自由使用、修改、二次开发或用于你自己的校园项目。
