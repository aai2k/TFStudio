---
title: 批量测量
description: 将测量曲线分配到基底位置，拟合单层薄膜并绘制结果。
ribbonIcon: batch-measurements
---

<!-- shot: batch-measurements | Position worksheet with measured T/R curves, substrate layout, and the selected spectrum -->
![包含九个 Ta₂O₅ 样片位置及测量光谱的位置工作表](/screenshots/batch-measurements-zh.png)

打开 **生产 → 测量数据 → 批量**。通过 **测量数据…** 打开实测光谱或实测椭偏。可一次选择多个文件，配置第一个文件并将曲线添加到设计，再用 **下一文件** 逐个处理。

在 **位置** 工作表中添加行，点击 T、R、Ψ 或 Δ 单元格分配当前设计中的测量曲线。可以直接输入坐标、点击 **在图中定位**，也可通过 **排列…** 生成网格或圆环。地图显示镀膜面，x 向右，y 向上。极角从 +x 方向逆时针增加。

在基底图上滚动可缩放。拖动空白处可平移，拖动边缘可以基底中心为基准调整尺寸。点击 **适合窗口** 可重置缩放和平移。

在 **设置** 中指定基底尺寸、材料、厚度、折射率模型和薄膜初始厚度。**拟合当前位置** 针对所选行执行单层薄膜表征，**拟合全部** 处理所有行，包括尚未定位的行。同一行同时包含 T/R 和 Ψ/Δ 时，两组数据独立拟合。取消操作会保留已完成的拟合。只读的 **拟合结果** 栏显示厚度、残差均方根和失败或跳过的原因。

**表面图** 可在指定波长绘制已定位的测量值，也可绘制拟合膜厚。支持二维热图、可旋转的三维曲面、反距离加权、平面、径向抛物面和二次曲面。曲面止于采样位置的凸包。方程中的 x 和 y 以毫米为单位。绘制 Δ 时所选相位分支上的测量值跨度必须小于 180°。

工作表及其设置保存在设计文件中。设计打开期间可查看拟合结果。

可通过[自动化 API](/zh/automation/api-reference/) 在 JavaScript、Python 或 MCP 中关联曲线、拟合位置并计算曲面。

<!-- shot: batch-measurements-surface | Rotatable 3D thickness surface with measured points, contours, and the fitted quadratic equation -->
![根据 Ta₂O₅ 合成样片数据拟合的三维膜厚曲面](/screenshots/batch-measurements-surface-zh.png)
