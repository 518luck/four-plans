import { errorFields, logger } from "../../../shared/logger.ts";
import { upstreamDetails } from "../../../shared/upstream.ts";
import contains from "@turf/boolean-point-in-polygon";
import distance from "@turf/point-to-line-distance";
import { areaList } from "@vant/area-data";
import boundaries from "china-map-geojson";
import gcoord from "gcoord";

type Geometry =
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "MultiPolygon"; coordinates: number[][][][] };
type District = {
  properties: { adcode: number; level: string };
  geometry: Geometry;
};

function cityAt(point: number[]) {
  for (const region of Object.values(boundaries.ProvinceData)) {
    for (const { id, geometry } of region.features) {
      if (!contains(point, geometry)) continue;
      const provinceCode = id.slice(0, 2) + "0000";
      const province = areaList.province_list[provinceCode];
      if (["11", "12", "31", "50", "81", "82"].includes(id.slice(0, 2)))
        return { name: province, code: provinceCode };
      const code = id.length === 4 ? id + "00" : id;
      const city = areaList.city_list[code] ?? areaList.county_list[code];
      if (province && city) return { name: province + " · " + city, code };
    }
  }
}

// Do not claim a district if the reported accuracy circle crosses its boundary.
function districtAt(point: number[], accuracy: number, features: District[]) {
  for (const { geometry, properties } of features) {
    if (properties.level !== "district" || !contains(point, geometry)) continue;
    const rings =
      geometry.type === "Polygon"
        ? geometry.coordinates
        : geometry.coordinates.flat();
    if (
      rings.some(
        (coordinates) =>
          distance(
            point,
            { type: "LineString", coordinates },
            { units: "meters" },
          ) <= accuracy,
      )
    )
      return;
    return areaList.county_list[properties.adcode];
  }
}

export async function locatePlace({
  longitude,
  latitude,
  accuracy,
}: Pick<GeolocationCoordinates, "longitude" | "latitude" | "accuracy">) {
  const point = gcoord.transform(
    [longitude, latitude],
    gcoord.WGS84,
    gcoord.GCJ02,
  );
  const city = cityAt(point);
  if (!city) return;
  if (city.code.endsWith("00")) {
    const timeout = AbortSignal.timeout(5000);
    let response: Response | undefined;
    const sensitive = [String(longitude), String(latitude), city.code];
    let raw: string | undefined;
    try {
      response = await fetch(
        `https://geo.datav.aliyun.com/areas_v3/bound/${city.code}_full.json`,
        {
          signal: timeout,
          referrerPolicy: "no-referrer",
          credentials: "omit",
        },
      );
      raw = await response.text();
      if (response.ok) {
        const { features } = JSON.parse(raw);
        const district = districtAt(point, accuracy, features);
        if (district)
          return { name: city.name + " · " + district, level: "区县" };
      } else {
        logger.warn({
          event: "life_map.district_failed",
          ...upstreamDetails(response, raw, sensitive),
          reason: "http_error",
        });
      }
    } catch (error) {
      // The offline city match remains useful without district boundaries.
      logger.warn({
        event: "life_map.district_failed",
        ...(response &&
          upstreamDetails(
            response,
            error instanceof SyntaxError ? raw : undefined,
            sensitive,
          )),
        reason: timeout.aborted
          ? "timeout"
          : !response
            ? "network"
            : error instanceof SyntaxError
              ? "invalid_json"
              : "boundary_failed",
        ...errorFields(error, sensitive),
      });
    }
  }
  return { name: city.name, level: "城市" };
}
