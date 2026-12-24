# DENTRA OpenCare Network 快速启动

## 1. 环境要求

- Node.js 22.13 或更高版本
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
- `check` 运行协议检查和自动测试，涵盖 160 个模拟分诊案例、三题分诊、无号源流程和跨站授权。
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

[打开独立评委演示](https://dentra-opencare-network.xsde2023.workers.dev/demo)。选择 Trouble swallowing yesterday，对比三种追问答案。选择 Braces consultation → Try the waitlist，以患者身份加入模拟候补，切换至 Clinic staff 放号，再切回 Patient 确认。可刷新同一标签页核对保存结果。此页面为公开的虚构案例演示，角色切换仅作用于本次模拟记录，无管理权限。

主站患者流程另行演示。

1. 在[线上主站](https://dentra-opencare-network.xsde2023.workers.dev/)选择“快速分诊”，点击“中文”。依次选择“牙列拥挤或牙套”“没有疼痛”“无出血或上述警示症状”，查看分诊。也可直接选首页的 Braces consultation 示例。
2. 点击“查看候补和更多诊所”。两家诊所都没列出正畸科，可以选择时段并加入模拟候补，再尝试扩大查询至附近模拟诊所，日期可扩至 1 月 18 日。模拟留号会替换候补，也可以取消。
3. 回到首页选择 Wisdom tooth pain，逐家授权查询固定的 2027 年 1 月 9–11 日模拟排班。爱牙支持模拟预约，Harbor 仅提供排班。跨站确认窗口只填虚构信息。
4. 选择 Trouble swallowing，确认预约、候补和留号入口已暂停，旧授权已清除。

快速分诊规则未经临床验证，仅限虚构案例演示，不产生真实预约，不发送通知。线上跨站查询只接受已配置的 HTTPS 站点。

- **主站**默认在本地模拟候补和扩大查询。正畸、儿童牙科、修复和种植四个科室可在加入候补后展开“可选 · 将模拟副本保存到 DENTRA”，另行同意后才会写入 D1。刷新后清除页面上的记录，不展示后台列表。退出候补、切换病例或模拟留号会尝试取消副本。
- **独立演示页**只使用固定的虚构正畸案例。显示 Saved in D1 表示已收到数据库返回的状态。可在同一标签页刷新后继续，点击 Start a new simulation 重新开始。角色切换无后台管理权限。
- **数据范围**限于随机凭证摘要、模拟编号、科室、时间偏好、状态、模拟号源、创建时间和停用标记，不保存姓名、症状、联系方式、模型密钥或聊天记录。记录 30 天后失效，后台分批清理。
- **本地开发**显示 This tab 时，记录保存在当前标签页；显示 In memory 时，刷新后重置。两种模式均不向线上数据库写入数据。

## 5. 启用自由对话

页面上方的确定性功能不需要模型。自由对话需要访问者在页面的 AI 模型设置中填写受支持的模型 API Key。Key 由官方浏览器 Runtime 管理，不写入项目代码。

## 6. 上线前修改

1. 将三个本地网址替换为三个 HTTPS 部署网址。
2. 修改 HOCON、`agent-manifest.json`、Peer 目录和 Bridge 的精确 Origin。
3. 重新运行 `npm run build`。
4. 对线上网址再次运行官方 `check_partner.mjs`。
5. 保留每个应用中的 `_headers`，并确认托管平台已经应用这些响应头。
