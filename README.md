# Meme Beat Ball H5 小游戏

这是一个独立 H5 竖屏小游戏原型：无限流程、左右移动踩块、踩空失败、广告续命、最远距离排行榜。

## 玩法

- 左右滑动，或点击屏幕左右半边，控制小球切换左 / 中 / 右三条轨道。
- 踩中发光节奏块继续前进。
- 踩空掉落失败。
- 失败后可以看广告继续，本局最多 2 次。
- 排行榜按历史最远距离排序。

## 文件

```text
index.html          页面入口，包含 Canvas、昵称输入弹窗、广告 SDK 引入
game.js             游戏主逻辑
game.json           抖音小游戏方向配置
project.config.json 抖音开发者工具项目配置
README.md           本说明
```

## 排行榜

排行榜逻辑参考 MemePlay 项目，继续使用同一个 CloudBase 接口：

```text
https://poloball-analytics-d1cgr97b043f9-1431279216.ap-shanghai.app.tcloudbase.com/game/leaderboard
```

但使用独立 channel 隔离榜单：

```text
MemeBeatBall
```

提交最高距离：

```json
{
  "action": "submitScore",
  "channel": "MemeBeatBall",
  "playerId": "...",
  "nickname": "梗球玩家1234",
  "score": 1280,
  "distance": 1280
}
```

拉取榜单：

```text
GET /game/leaderboard?action=getTop&channel=MemeBeatBall&limit=50
```

说明：后端排行榜字段仍使用 `score` 做排序；本项目把 `score` 当作“最远距离米数”使用，前端显示为 `1280m`。

## 广告续命

广告逻辑参考原项目的 MetaH5Ad：

- `MetaH5Ad.isAdSupport(1, callback)` 检查激励视频支持。
- `MetaH5Ad.showAd(1, callback)` 播放广告。
- 只有回调状态为 `4`，或返回显式 `rewarded/completed`，才发放续命。

本地调试时，如果是 `localhost / 127.0.0.1 / file://`，会自动模拟广告成功，方便测试流程。正式环境缺少 SDK 不会发放续命。

## 本地运行

直接打开 `index.html` 可以跑。更推荐使用本地静态服务器：

```bash
python -m http.server 8080
```

然后访问：

```text
http://127.0.0.1:8080/
```

## 当前版本范围

已实现：

- 竖屏 Canvas 自适配。
- 伪 3D 霓虹跑道。
- 无限节奏块生成。
- 三轨道左右移动。
- 踩块判定、连击、距离、分数。
- 踩空失败。
- 广告续命入口。
- 本地历史最远距离。
- CloudBase 排行榜提交 / 拉取 / 改名。

未实现：

- 真实音乐谱面同步。
- 皮肤系统。
- 金币经济。
- 复杂音效与背景音乐。
- 真实 3D WebGL 模型。
