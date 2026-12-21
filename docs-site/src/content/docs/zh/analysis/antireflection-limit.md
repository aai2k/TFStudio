---
title: 减反射极限
description: 选定波段和两种膜料的折射率，比较 Amotchkina 和 Willey 两种经验估算，判断增加宽带减反膜的总光学厚度还能把正入射平均反射率降低多少。
ribbonIcon: antireflection-limit
---

宽带减反膜做得更厚，平均反射率还能降多少？**分析 → 其他 → 减反射极限**给出正入射时单面镀膜的两种经验估算。选定波段，并输入两种膜料的折射率。这里假定折射率是实数，且不随波长变化。无需打开设计即可比较两条曲线。

<!-- shot: antireflection-limit | 400–1200 nm, ten clusters, n0=1, ns=1.52, nL=1.45, nH=2.35, b=3 -->
![400–1200 nm 波段内，Amotchkina 和 Willey 估算的平均反射率随镀膜总光学厚度的变化。](/screenshots/antireflection-limit-zh.png)

## 计算的量

横轴是**镀膜总光学厚度** $\sum_i n_i d_i$，单位为 nm。表格中每增加一行，经验模型就增加一组膜层。纵轴是**波段内的平均反射率**，以百分比表示。

- **Amotchkina** 曲线逐渐接近点线 $R_\infty$。这是在所选折射率和波段下对厚膜极限的估算。
- **Willey** 曲线随厚度增加而继续下降。**结果**表中的星号表示该值超出了拟合范围。导出的 CSV 将估算数值和外推标记分列保存。
- **前表面镀膜**标记给出当前设计在该波段内的平均反射率。设计必须同时使用选定的两种膜料，且膜料、入射介质及基底在整个波段内均无吸收，折射率与输入的常数一致。计算将基底视为半无限介质，只考虑前表面镀膜。

## 控件与设置

在 **λ** 处输入波长范围，单位为 nm。波长上限至少为下限的 1.4 倍。在**设置**中输入入射介质和基底的折射率 $n_0$、$n_s$，以及低折射率和高折射率膜料的折射率 $n_L$、$n_H$，其中 $n_H>n_L>n_0$。

**膜层组数**决定曲线延伸到的光学厚度。**校准系数 b** 是第一组膜层的 Amotchkina 估算值与 $R_\infty$ 之比，默认为 3。在**目标反射率 (%)** 中输入指标值即可画出水平参考线。**结果**表列出每组厚度对应的两种估算值，可复制或另存为 CSV。脚本可通过 [API 参考](/zh/automation/api-reference/#独立光学分析)中介绍的方法获取相同的数值。

## 如何读图

上图的波段为 400–1200 nm，取 $n_0=1$、$n_s=1.52$、$n_L=1.45$、$n_H=2.35$、$b=3$。Amotchkina 渐近值为 **0.5095%**。

| 膜层组数 | 光学厚度 (nm) | Amotchkina (%) | Willey (%) |
| ---: | ---: | ---: | ---: |
| 1 | 691.3 | 1.5286 | 1.1762* |
| 2 | 1382.7 | 0.8825 | 0.9488 |
| 10 | 6913.3 | 0.5687 | 0.5761* |

从一组增至两组，两种估算值都降至 1% 以下。增至十组时，Amotchkina 估算值已接近渐近值。两条曲线均由优化后的膜系拟合得到，某一具体膜系的平均反射率可以高于或低于曲线。

## 理论

设每组膜层的光学厚度为 $D_c$，则 $m$ 组膜层对应点的横坐标为 $D_m=mD_c$。波段的最长波长以及两种膜料的折射率对比度决定单组的光学厚度。有限厚度下的 Amotchkina 估算式为

$$
D_c=\lambda_{\max}\left[\frac12+\frac1\pi\arcsin\!\left(\frac{n_H-n_L}{n_H+n_L}\right)\right],
\qquad \bar R_A(m)=R_\infty\, b^{1/m}.
$$

Willey 拟合使用长短波长比 $B=\lambda_{\max}/\lambda_{\min}$、相对低折射率 $L=n_L/n_0$、归一化的折射率差 $\Delta=(n_H-n_L)/n_0$，以及以几何平均波长为单位的光学厚度 $t=D_m/\sqrt{\lambda_{\min}\lambda_{\max}}$。下式算出的反射率以百分比表示。

$$
\bar R_W(m)=4.378\,\frac{(e^{B-1.4}-1)(L-1)^{3.5}}{\Delta\,t^{0.31}}.
$$

拟合时的入射介质为空气，参数范围为 $1.4\le B\le5$、$1.1\le L\le2.2$、$0.4\le\Delta\le2.8$ 和 $1\le t\le9$。在上例中，第一个点的归一化光学厚度小于 1，第十个点超过 9。使用空气以外的入射介质同样属于外推。

## 参考文献

- T. V. Amotchkina, “Computational experiments on the design of antireflection coatings and an empirical expression for the minimum residual reflectance,” *Numerical Methods and Programming* **9**, 90–92 (2008)。[论文](https://www.mathnet.ru/eng/vmp422)
- A. V. Tikhonravov 等, “Estimation of the average residual reflectance of broadband antireflection coatings,” *Applied Optics* **47**, C124–C130 (2008)。[doi:10.1364/AO.47.00C124](https://doi.org/10.1364/AO.47.00C124)
- R. R. Willey, *Practical Design and Production of Optical Thin Films*，第 2 版，第 93–94 页，式 2.1 (2002)。[出版社](https://www.routledge.com/Practical-Design-and-Production-of-Optical-Thin-Films/Willey/p/book/9780429222559)
