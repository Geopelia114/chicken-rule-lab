# Chicken Rule Lab（方块鸡实验场）

一只鸡踩到草地就右转并铺上羊毛，踩到羊毛就左转并擦去，然后向前走一格。只靠这两条规则，它就能修出一条长路。你可以改动规则、摆上第二只鸡，也可以让蜜蜂在立体方块之间飞行。

## 下载游玩

下载并解压 **chicken-rule-lab-v1.0.zip**，用 Chrome 或 Edge 打开里面的 **chicken-rule-lab.html** 就能离线游玩。浏览器会在这台设备上记住进度。[下载 v1.0 离线包](https://github.com/Geopelia114/chicken-rule-lab/releases/download/v1.0/chicken-rule-lab-v1.0.zip)

- 选 **单鸡长路**，从头播放，看第一段长路怎样从一团乱纹里长出来。点 **单步** 或 **退一步**，可以逐格检查鸡的走法。
- 打开 **画图与改规则**，给起始地面涂色，摆放鸡或蜜蜂，修改转向和步长。还可以把方案导出成 JSON 文件，发给朋友接着玩。
- 选 **十二色三角**，在 **远期全景** 下点 **3,000 亿步**，就能查看那一步的三角形。放大可以看方块，点 **跟拍** 能找到鸡。改过的方案会从你设定的起点演算。

想和视频对照时，点 **对照原片**，选择本地视频，再按需要载入中文或英文字幕。支持 TTML 和 WebVTT 格式。重新打开网页后，需要重新选择媒体文件。

## 从源码运行

打开仓库根目录的 **index.html** 即可运行。场景定义在 **src/scenes.js**，模拟规则和演算逻辑在 **src/simulation.js**。

要生成与发布版相同的离线包，在仓库根目录用 Python 3 运行下面的命令。生成的压缩包位于 **dist** 目录。

~~~sh
python tools/package_release.py v1.0
~~~

各章实验按 Catica 视频中的出场顺序编排。[在 YouTube 上观看原片](https://www.youtube.com/watch?v=BAvGtkcJI24)
