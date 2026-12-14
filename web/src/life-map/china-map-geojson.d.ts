declare module "china-map-geojson" {
  const data: {
    ProvinceData: Record<
      string,
      {
        features: {
          id: string;
          geometry:
            | { type: "Polygon"; coordinates: number[][][] }
            | { type: "MultiPolygon"; coordinates: number[][][][] };
        }[];
      }
    >;
  };
  export default data;
}
