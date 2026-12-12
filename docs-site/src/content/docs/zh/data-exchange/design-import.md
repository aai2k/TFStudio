---
title: 设计导入
description: 将 TFCalc（.tfd）、Essential Macleod（.dds）和 OptiLayer（.dsg）设计文件读入项目，成为 TFStudio 设计，并把其中的材料与你的材料目录对应起来。
ribbonIcon: import-designs
---

功能区“设计”选项卡“项目”组中的**导入**读取 TFCalc（`.tfd`）、Essential Macleod（`.dds`）和 OptiLayer（`.dsg`）保存的镀膜设计，并把它们作为 TFStudio 设计加入某个项目文件夹。可以一次选取任意数量、来自任一程序的文件；每个文件成为一个设计。

<!-- shot: import-designs | two Essential Macleod designs and a TFCalc mirror picked at once, the three-cavity narrowband filter highlighted with its stack, materials and spectrum -->
![设计导入](/screenshots/import-designs-zh.png)

## 计算的量

左侧列表给出读取到的每个设计：程序、层数，以及还有多少材料名称需要指定材料；无法读取的文件列在下方并注明原因。

高亮的设计显示其入射介质、基底、出射介质和参考波长；其膜层堆栈，每层的厚度以 nm 计，旁边是文件对该层的描述（光学厚度、锁定）；堆栈上方是所有假设和略去的内容，包括无法计算厚度的膜层；材料表；以及在所有材料都指定后，按文件自身绘图范围计算的正入射 T、R 和 A。

## 控件与设置

**添加文件…**把新选取的文件加入同一批。

**材料**：设计用到的每个名称都在你的目录中按名称精确查找，优先选择从同一程序导入的材料，用户目录优先于内置库；`Air` 始终对应内置的 Air。名称在整批中共享，因此指定一次即覆盖所有使用它的设计。请先导入该程序的材料文件（材料编辑器，**添加 → 从 TFCalc、Macleod 或 OptiLayer 文件导入…**），这样名称才能被找到。未指定的名称作为缺失材料导入，设计编辑器会标记它，可用**替换材料**修正。

- **OptiLayer** 只用缩写命名材料，因此读取器在设计所在文件夹中查找：项目文件中的缩写对应表，否则取在控制波长处折射率与层中记录值相同的材料文件。文件夹中的基底文件提供介质，项目未指明基底时也由此提供基底。
- **Essential Macleod** 按其数据库的写法命名材料，而该数据库是计算机上的一个文件夹：程序自身设置中的材料文件夹，或安装程序的默认位置。标题栏中的 **Essential Macleod 材料…**可让整批改用另一个文件夹。其材料在表格点之间按该程序的方式读取，因此导入的设计给出与该程序相同的数值。
- 在设计所在文件夹或程序数据库中找到的材料会标明来源，并随设计一起保存，如同 `.tfs` 携带其材料。在该行选取一个目录材料即改用它；状态旁的按钮可恢复文件中的定义。

**底栏**：TFCalc 文件不记录波长单位，但每一层都同时保存四分之一波数和物理厚度，二者只在正确的单位下相符，因此单位开关从文件中读出单位；也可设为 nm 或 µm，与文件不符时设计中会注明。选择项目文件夹，然后按**导入**；设计编辑器会打开最后加入的设计。

Rugate 或渐变折射率设计会被拒绝并注明原因：OptiLayer 的 rugate 层、Essential Macleod 的堆积密度层和 TFCalc 的可变材料构建的是渐变折射率，而 TFStudio 没有能够承载它的渐变层。

## 文件约定

| 量 | TFCalc | Essential Macleod | OptiLayer | 在 TFStudio 中 |
|---|---|---|---|---|
| 层编号 | 从基底起 | 从入射介质起 | 从基底起 | 无论来自哪个程序，存储方式相同 |
| 层厚度 | 物理厚度 nm；QWOT 仅作参考 | $\lambda_0$ 处的全波光学厚度，或物理厚度 | 控制波长处的四分之一波数，按层中记录的折射率，在匹配角度下定义 | 物理厚度 nm（[理论](#理论)） |
| 吸收层 | 物理厚度 nm | 光学厚度，按 $n$ 的实部 | 四分之一波数，按 $n$ 的实部；在匹配角度下为倏逝波的层按正入射换算并注明 | 物理厚度 nm |
| 参考波长 | Environment，由各层数据判断 | 按文件的单位 | 控制波长 | nm |
| 背面 | 背面层 | 无 | 无 | 背面堆栈；表面模式随之设置 |
| 出射介质 | Environment；与基底相同表示半无限基底，否则计算两个表面 | 基底即出射介质 | 项目文件；基底为半无限，即程序的默认设置 | 按文件，并相应设置评估模式 |
| 基底厚度 | Environment，mm | 未使用 | 文件中没有 | 文件没有时取 TFStudio 默认值 |
| 常数折射率 | 无 | 以数字作为材料名称，且目录中没有同名材料时 | 文件夹中没有匹配材料时取记录的折射率 | 设计中的常数折射率材料 |
| 锁定层 | Optimize = No | Lock | 状态 F | 锁定 |

堆栈公式及其符号、文件中的入射角和匹配角度，以及读取时略去或假设的内容（优化目标、层分组、链接层、第一个之外的环境、监控设置、项目未指明的介质）都以程序当前的语言写入设计的备注。

## 理论

光学厚度以该层在文件波长处折射率的实部 $n$ 换算为物理厚度：

$$
\begin{aligned}
& \text{Essential Macleod, full waves } T \text{ at } \lambda_0\text{:} & \quad d &= T \cdot \lambda_0 / n(\lambda_0) \\
& \text{OptiLayer, quarter waves } Q \text{ at } \lambda_c\text{:} & \quad d &= Q \cdot \lambda_c / (4 n \cos\theta) \\
& & \quad \sin\theta &= n_m \sin\theta_m / n
\end{aligned}
$$

$\theta_m$ 为匹配介质（折射率 $n_m$）中的匹配角度。当 $n_m \sin\theta_m \ge n$ 时光波为倏逝波，没有实的 $\cos\theta$，因此该层按正入射换算并注明。
