import contains from "@turf/boolean-point-in-polygon";
import { areaList } from "@vant/area-data";
import boundaries from "china-map-geojson";

// Only use current names. Older boundary codes may no longer be in the picker.
export function locateCity(longitude: number, latitude: number) {
  for (const region of Object.values(boundaries.ProvinceData)) {
    for (const { id, geometry } of region.features) {
      if (!contains([longitude, latitude], geometry)) continue;
      const province = areaList.province_list[id.slice(0, 2) + "0000"];
      if (
        [
          "北京市",
          "天津市",
          "上海市",
          "重庆市",
          "香港特别行政区",
          "澳门特别行政区",
        ].includes(province)
      )
        return province;
      const city =
        id.length === 4
          ? areaList.city_list[id + "00"]
          : areaList.county_list[id];
      if (province && city) return province + " · " + city;
    }
  }
}
