# 北大湖 · 山间滑行手册

通过 3D 山体、公开雪道线和有来源的平均宽度，帮助行前理解山体起伏与路线。

网站：https://sdxzy.github.io/beidahu-ski/

## 使用边界

- 高程采用历史 Copernicus DEM GLO-30，原始网格约 22 × 31 米，不能反映当前雪面、雪包或跳台。
- 雪道线来自 OpenStreetMap；宽度带采用可匹配的历史平均宽度，不表示实测的逐点边界或最窄处。
- 当日开放、路线连接和现场导航能力未获验证；实际滑行以现场标牌、封闭线和工作人员说明为准。
- 数据授权和来源说明不等同于地图公开发布或导航业务的合规认证。

## 静态部署

本仓库根目录直接发布到 GitHub Pages，发布源为 `main` 分支的 `/`。无需安装依赖或构建。推送更新后由 GitHub 重新发布。

本地预览：

```sh
python3 -m http.server 8080
```

打开 http://localhost:8080/ 。

## 数据与许可

保留页面和 `data/` 内的来源、时间、精度与验证说明。

- 地图 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，适用 [ODbL](https://opendatacommons.org/licenses/odbl/1-0/)。
- Copernicus DEM 的许可文件位于 [`licenses/Copernicus-DEM-license.pdf`](licenses/Copernicus-DEM-license.pdf)。
- Three.js 许可位于 [`vendor/THREE-LICENSE.txt`](vendor/THREE-LICENSE.txt)。

produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved

The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.
