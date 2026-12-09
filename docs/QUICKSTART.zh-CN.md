# DENTRA OpenCare Network 快速启动

## 1. 环境要求

- Node.js 22 或更高版本
- Chrome、Edge 或其他现代浏览器
- 本地功能和自动测试不需要购买服务器，也不需要模型 API Key

## 2. 构建与验收

在项目根目录运行：

```bash
npm run build
npm run check
npm run check:live
```

- `build` 生成三个 Agent Network 及发现文件。
- `check` 运行协议检查和 39 项自动测试，其中包含 28 个临床场景。
- `check:live` 临时启动三个独立 Origin，并验证 HTTP、CORS 和 Bridge。

## 3. 启动演示

分别打开三个终端，在每个终端进入项目根目录，然后运行：

```bash
npm run serve:dentra
```

```bash
npm run serve:aiya
```

```bash
npm run serve:peer-b
```

打开以下页面：

| 页面 | 地址 | 用途 |
| --- | --- | --- |
| DENTRA Navigator | <http://127.0.0.1:8080/> | 分诊、发现 Peer、选择和授权 |
| 爱牙诊所 | <http://localhost:8081/> | 查询号源、完成模拟预约 |
| Harbor Smile / Peer B | <http://localhost:8083/> | 查询只读号源，验证无预约权限 |

端口不同，因此爱牙诊所和 Peer B 即使都使用 `localhost`，仍是两个独立 Origin。

## 4. 建议演示流程

1. 在 DENTRA 输入“智齿剧痛，脸肿两天”。
2. 展示系统返回 `urgent` 和口腔颌面外科方向。
3. 刷新诊所目录，对比爱牙诊所和只读 Peer B。
4. 选择爱牙诊所。此时系统还没有授权数据。
5. 只授权 `department`、`urgency` 和 `preferredDate`，选择单次授权。
6. 查询爱牙诊所号源并打开爱牙诊所自己的预约窗口。
7. 输入姓名和电话。DENTRA 只收到不含身份信息的预约回执。
8. 改选 Peer B，展示其只有查询能力，没有预约能力。
9. 返回 DENTRA 撤销授权，展示授权记录和来源记录。

## 5. 启用自由对话

页面上方的确定性功能不需要模型。自由对话需要访问者在页面的 AI 模型设置中填写受支持的模型 API Key。Key 由官方浏览器 Runtime 管理，不写入项目代码。

## 6. 上线前修改

1. 将三个本地网址替换为三个 HTTPS 部署网址。
2. 修改 HOCON、`agent-manifest.json`、Peer 目录和 Bridge 的精确 Origin。
3. 重新运行 `npm run build`。
4. 对线上网址再次运行官方 `check_partner.mjs`。
5. 保留每个应用中的 `_headers`，并确认托管平台已经应用这些响应头。
