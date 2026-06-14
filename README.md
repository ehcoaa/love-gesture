# Gesture Love Particles

一个基于 `Canvas + MediaPipe Hands` 的浪漫互动网页作品：

- 未识别状态下，粒子以银河轨迹漂浮
- 识别到手势 `1 / 2 / 3 / 4` 时，银河粒子会聚合成对应数字
- 识别到手势 `5` 时，粒子会聚合成 `LOVE`
- `LOVE` 阶段还包含四面八方飞来的爱心、字下方的跳动爱心轮廓，以及后续持续随机出现的爱心烟花
- 支持摄像头手势识别，也支持键盘直接触发演示

## 效果预览

建议在 `README` 中放三张图，阅读会最直观：

### 银河待机态
![银河待机态](./docs/screenshots/idle.jpg)

### 数字聚合态
![数字聚合态](./docs/screenshots/digit-2.jpg)

### LOVE 浪漫态
![LOVE 浪漫态](./docs/screenshots/love.jpg)

如果你当前仓库里还没有这三张图，可以后续放到：

```text
docs/screenshots/idle.jpg
docs/screenshots/digit-2.jpg
docs/screenshots/love.jpg
```

## 项目特性

- 手势识别：
  - 基于 `@mediapipe/tasks-vision`
  - 以“握拳为基准，伸直多少根手指就是几”为核心规则
  - 支持左手 / 右手
- 粒子系统：
  - 银河待机动画
  - 粒子聚散转场
  - 数字 / LOVE 文字点云采样
  - 爱心飞入与爱心烟花
- 交互方式：
  - 摄像头实时手势识别
  - 键盘模拟控制

## 技术栈

- [Vite](https://vite.dev/)
- [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision)
- [fingerpose](https://www.npmjs.com/package/fingerpose)
- 原生 `Canvas 2D`

## 本地运行

### 1. 安装依赖

```bash
npm install
```

### 2. 启动开发环境

```bash
npm run dev
```

默认会启动本地开发服务器，通常可在：

```text
http://127.0.0.1:5178
```

如果端口被占用，Vite 会自动切换到新的端口。

### 3. 生产构建

```bash
npm run build
```

### 4. 本地预览构建产物

```bash
npm run preview
```

## 使用说明

### 摄像头手势

项目支持以下识别规则：

- `1`：只伸出食指
- `2`：只伸出食指、中指
- `3`：只伸出食指、中指、无名指
- `4`：四根长手指全部伸出，拇指收回
- `5`：五指全部张开
- 无手势 / `Esc`：退出识别效果，回到银河状态

### 键盘控制

为了方便演示和调试，可以直接按键盘：

- `1`：显示数字 `1`
- `2`：显示数字 `2`
- `3`：显示数字 `3`
- `4`：显示数字 `4`
- `5`：显示 `LOVE`
- `Esc`：退出识别效果，回到银河待机态

## 预览模式

项目内置了一个简单的预览状态参数，方便固定到某一画面：

- `?preview=idle`
- `?preview=2`
- `?preview=5`

例如：

```text
http://127.0.0.1:5178/?preview=5
```

这对于演示和补截图很有帮助。

## 目录结构

```text
love/
├─ public/
│  ├─ mediapipe/
│  └─ models/
├─ src/
│  ├─ main.js
│  └─ style.css
├─ docs/
│  └─ screenshots/
├─ index.html
├─ package.json
├─ vite.config.js
└─ README.md
```

## 后续可继续优化

- 针对不同手型继续微调手势识别阈值
- 增加更多 LOVE 场景特效
- 增加音效或背景音乐
- 为移动端进一步优化摄像头与布局体验
