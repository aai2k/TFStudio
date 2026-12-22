---
title: 椭偏仪评估
description: 计算各向同性镀膜的反射椭偏角 Ψ 和 Δ，查看它们随波长或入射角的变化。将光谱椭偏仪的实测曲线叠加在计算光谱上，比较同一镀膜面的结果。
ribbonIcon: ellipsometry
head:
  - tag: title
    content: 薄膜椭偏分析与 Ψ、Δ 光谱 | TFStudio 文档
---

椭偏窗口计算当前设计的椭偏角 $\Psi$ 和 $\Delta$，也就是椭偏仪报告的两个数。用它可以**预测仪器应当看到的结果**，或与测量结果比较。只模拟各向同性样品的反射；透射、广义椭偏和穆勒矩阵椭偏不在其范围内。

<!-- shot: ellipsometry | 100 nm SiO2 on silicon at 65°, spectral sweep 400-800 nm, Ψ and Δ on -->
![椭偏仪评估](/screenshots/ellipsometry-zh.png)

## 计算的量

- **Ψ**，单位为度，位于左轴，0 到 90°：$\tan\Psi$ 是 p 与 s 反射振幅之比。
- **Δ**，单位为度，位于右轴，0 到 360°：p 与 s 反射之间的相位差。

在[实测椭偏](/zh/data-exchange/measured-ellipsometry/)中加入的实测 $\Psi$ 和 $\Delta$ 会叠加在光谱扫描上，画为带空心点的点线，只画在其测量的那一面，$\Delta$ 换算到窗口所显示的约定。

将指针悬停在图上可比较计算曲线与导入的曲线。每个实测读数都标有入射角。如果最近采样点的波长与指针处不同，提示框还会标出该采样点的波长。

## 控件与设置

**Ψ / Δ**：显示或隐藏各条曲线；最后一条显示的曲线不能关闭。

**设置**：**模式**为在固定**入射角 (°)**（默认 65°）下扫描波长（**光谱**），或在固定 **λ (nm)** 下扫描入射角（**角度**），该波长跟随设计的参考波长。**面**选择正面或背面镀膜；每一面都是其自身表面上的一次相干反射。**Δ 约定**为 **Azzam–Bashara**（椭偏仪写入文件所用的符号，默认值），或用于另一种时间约定数据的 **360° − Δ**。两者的 $\Psi$ 相同。

**范围警告**：当扫描超出某种材料的数据范围时出现 ⚠ 徽标。

**环境**：在有多个[环境](/zh/design/environments/)的设计上，**当前**跟随设计编辑器显示的环境，按编号选中的环境即使已关闭也让窗口停留在它上面，**全部**用各自的颜色绘制每个开启的环境，$\Psi$ 为实线、$\Delta$ 为虚线，表格为每个环境给出各自的 $\Psi$ 和 $\Delta$ 列。这一选择不随设计保存。

**结果**：$\Psi$ 和 $\Delta$ 对扫描变量的数值。

## 镀膜的 Ψ 与 Δ

裸介质在布儒斯特角以下 $\Delta = 180^\circ$，以上为 0°，$\Psi$ 在布儒斯特角处降到 0；裸吸收表面在 Azzam–Bashara 约定下，于其主入射角处 $\Delta = 90^\circ$。这些都是检查测量符号的有用参照。薄膜会使 $\Psi$ 和 $\Delta$ 随波长振荡。

本窗口只做正向计算。若要从测量中求出厚度或光学常数，请在[实测椭偏](/zh/data-exchange/measured-ellipsometry/)中拟合。

## 理论

$r_s$ 和 $r_p$ 是膜系对 s 光和 p 光的振幅反射系数，$r = (\eta_0 - Y) / (\eta_0 + Y)$，倾斜导纳与表面导纳 $Y$ 与[导纳图](/zh/analysis/admittance/)相同。于是（Macleod，式 14.17）：

$$
\begin{aligned}
\rho &= \tan\Psi \cdot e^{i\Delta} \\
\tan\Psi &= \lvert r_p\rvert / \lvert r_s\rvert \\
\Delta &= \varphi_p - \varphi_s + 180^\circ
\end{aligned}
$$

$\varphi_s$ 和 $\varphi_p$ 是 Macleod 约定 $N = n - ik$ 下的反射相移。180° 把由 $\eta_p = N / \cos\theta$ 构成的 p 反射系数换成椭偏所用的符号，所得即 Azzam–Bashara 的 $\Delta$。**360° − Δ** 是它的复共轭，即同一样品在另一种时间约定下的值。$\Delta$ 归入 0 到 360°，因此实测值 −12° 画在 348° 处。

## 参考文献

- H. A. Macleod, *Thin-Film Optical Filters*, 5th ed., Section 14.2, pp. 544–560（式 14.17）：反射与透射中的椭偏参数。
- H. G. Tompkins and E. A. Irene, *Handbook of Ellipsometry* (William Andrew, 2005).
