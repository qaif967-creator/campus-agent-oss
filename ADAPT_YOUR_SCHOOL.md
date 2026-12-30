# 15 分钟适配你的学校（多高校接入指南）

不管你是否会写代码，只要跟着下面 4 步，或者把本指南直接丢给你的 AI 编程助手，就能快速改出属于你们学校的 **Campus Agent**。

## 第 1 步：复制学校配置模板

把 `schools/_template/` 复制一份，改成你们学校的英文简称，例如 `schools/pku/` 或 `schools/zju/`：

```bash
cp -r schools/_template schools/<your-school-id>
```

打开 `schools/<your-school-id>/school.config.json`，按你们学校实际情况修改：

```json
{
  "schoolId": "your-school-id",
  "schoolName": "XX 大学",
  "shortName": "X大",
  "appName": "XX 校园助手",
  "sealChar": "学",
  "packageId": "edu.yourschool.campusagent",
  "theme": {
    "accent": "#B23A2E",
    "accentDeep": "#8F2D22",
    "accentSoft": "#FAECE9",
    "paperBg": "#F3F4F1",
    "hairline": "#DCDFD9"
  },
  "jwxt": {
    "vendor": "zfsoft",
    "baseUrl": "https://jwxt.your-school.edu.cn/jwglxt",
    "allowedDomains": ["*.your-school.edu.cn"],
    "casLoginUrl": "https://auth.your-school.edu.cn/authserver/login",
    "readonlyMode": true
  },
  "buildings": [
    { "alias": "一教", "canonicalName": "第一教学楼", "roomPrefix": "1" }
  ],
  "defaultBuilding": "第一教学楼",
  "kbDocsDir": "schools/your-school-id/docs"
}
```

## 第 2 步：切换生效学校

打开 `client/src/config/schoolConfig.ts`，把第 6 行的导入路径改成你新建的配置文件：

```ts
import activeSchoolConfig from '../../../schools/<your-school-id>/school.config.json';
```

同步在 `client/app.config.ts` 中修改 `name`、`android.package` 与 `ios.bundleIdentifier`。

## 第 3 步：核对教务系统类型

- **正方教务系统（`jwglxt`）**：全国大量高校与本项目参考配置（SWUPL）同源，通常只需修改 `baseUrl`、`allowedDomains` 和登录入口即可直接使用课表/成绩/空教室只读抓取。
- **强智 / 树维 / 自研教务**：请参考 `client/src/jwxt/webLoginScripts.ts` 中的只读抓取脚本结构，在浏览器 F12 网络面板中确认课表/成绩的只读接口路径并替换解析函数。

> ⚠️ **红线提醒**：提交适配代码时，严禁包含任何自动选课、抢课、退课、验证码破解或将学生个人成绩上传至第三方服务器的逻辑。

## 第 4 步：放入本校公开制度文档（可选）

把你们学校官网公开的《学生手册》《转专业办法》《学籍管理规定》等纯文本（`.txt` / `.md`）放进 `schools/<your-school-id>/docs/`，AI 助手就会自动结合本校校规回答问题。

## 提交 PR 加入「已适配高校清单」

本地跑通后，欢迎向主仓库提交 Pull Request，把你的学校加进 `README.md` 的「已适配高校」表格里，让更多本校同学直接用上！
