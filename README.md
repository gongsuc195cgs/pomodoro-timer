# 🍅 番茄钟

一个美观的桌面番茄钟，基于 Electron 构建。帮助你用番茄工作法专注做事。

## 功能

- **计时**：专注 25min / 短休息 5min / 长休息 15min，时长可自定义
- **提醒**：阶段结束时系统通知 + 提示音
- **自动循环**：每 4 个番茄自动进入长休息，可开启「自动开始下一阶段」
- **任务统计**：每日番茄数 + 最近 7 天柱状图，数据自动保存
- **迷你模式**：一键缩成小窗，边工作边看
- **置顶显示**：窗口可置顶
- **系统托盘**：关闭按钮最小化到托盘，托盘显示今日完成数

## 运行（开发）

```bash
npm install
npm start
```

## 打包成安装包

```bash
npm run make:icons   # 生成图标（首次或图标变更后执行）
npm run dist         # 生成 dist/番茄钟 Setup x.x.x.exe
```

## 数据存储

设置与统计保存在系统用户数据目录 `%APPDATA%\番茄钟`。

## 项目结构

```
├── main.js          # Electron 主进程（窗口/托盘/持久化）
├── preload.js       # 安全桥接层
├── renderer/        # 界面（HTML/CSS/JS）
├── assets/          # 运行时图标
├── scripts/
│   ├── make-icon.js   # 生成番茄图标
│   └── smoke-test.js  # 冒烟测试（需以调试端口启动后运行）
```

## 技术栈

- [Electron](https://www.electronjs.org/)
- [electron-builder](https://www.electron.build/)（打包）
