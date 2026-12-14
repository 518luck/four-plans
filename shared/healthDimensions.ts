import {
  HEALTH_TEXT_LIMIT,
  stresses,
  influences,
  energyLevels,
} from "./health.ts";

export type HealthField = {
  key: string;
  label: string;
  required?: boolean;
  options?: string[];
  unit?: string;
  decimal?: boolean;
  hint?: string;
};

const remark: HealthField = { key: "note", label: "备注" };
const level = ["低", "中", "高"];

export const dimensionFields = {
  water: [{ key: "amount", label: "饮水量", unit: "ml", required: true }],
  exercise: [
    {
      key: "activity",
      label: "运动类型",
      options: [
        "步行",
        "跑步",
        "骑行",
        "游泳",
        "力量训练",
        "球类",
        "瑜伽",
        "其他",
      ],
      required: true,
    },
    { key: "minutes", label: "运动时长", unit: "分钟", required: true },
    { key: "intensity", label: "运动强度", options: ["低", "中等", "高"] },
    remark,
  ],
  body: [
    { key: "energy", label: "精力", options: energyLevels },
    { key: "symptoms", label: "身体感受", hint: "例如，肩颈酸痛或精神不错" },
    { key: "height", label: "身高", unit: "cm", decimal: true },
    { key: "weight", label: "体重", unit: "kg", decimal: true },
    { key: "waist", label: "腰围", unit: "cm", decimal: true },
    { key: "pulse", label: "心率", unit: "次/分" },
    { key: "systolic", label: "收缩压", unit: "mmHg" },
    { key: "diastolic", label: "舒张压", unit: "mmHg" },
  ],
  stress: [
    { key: "stress", label: "压力程度", options: stresses, required: true },
    { key: "source", label: "主要来源", options: influences },
    { key: "action", label: "缓解方式", hint: "例如，散步、找朋友聊聊" },
    {
      key: "effect",
      label: "感受变化",
      options: ["缓解了", "没变化", "更紧张"],
    },
    remark,
  ],
  growth: [
    {
      key: "focus",
      label: "关注方向",
      options: ["学习", "自我认知", "自主决策", "生活目标", "成就感", "意义感"],
    },
    {
      key: "satisfaction",
      label: "生活满意度",
      options: ["很不满意", "不满意", "一般", "满意", "很满意"],
    },
    {
      key: "reflection",
      label: "收获或感悟",
      hint: "今天有什么值得记住的事？",
    },
    { key: "next", label: "下一步", hint: "接下来想尝试什么？" },
  ],
  relationship: [
    {
      key: "person",
      label: "和谁相处",
      options: ["家人", "伴侣", "朋友", "同事", "同学", "其他"],
      required: true,
    },
    {
      key: "feeling",
      label: "相处感受",
      options: ["愉快", "平淡", "有分歧", "紧张", "得到支持"],
    },
    { key: "note", label: "互动记录", hint: "发生了什么？" },
  ],
  connection: [
    { key: "lonely", label: "孤独感", options: level },
    { key: "belonging", label: "归属感", options: level },
    {
      key: "support",
      label: "支持与参与",
      options: ["有人倾听", "获得帮助", "帮助他人", "参加活动", "需要支持"],
    },
    remark,
  ],
  habit: [
    {
      key: "habit",
      label: "生活习惯",
      options: [
        "饮酒",
        "久坐",
        "用眼",
        "户外活动",
        "口腔护理",
        "个人卫生",
        "其他",
      ],
      required: true,
    },
    { key: "minutes", label: "持续时间", unit: "分钟" },
    {
      key: "note",
      label: "具体情况",
      hint: "例如，饮品种类和饮用量、用眼后的感受",
    },
  ],
  environment: [
    {
      key: "context",
      label: "环境因素",
      options: ["居住环境", "工作环境", "空气", "噪声", "采光", "安全", "其他"],
      required: true,
    },
    { key: "impact", label: "感受", options: ["舒适", "一般", "不适"] },
    { key: "note", label: "情况与改善措施" },
  ],
  prevention: [
    {
      key: "event",
      label: "档案类型",
      options: ["疾病", "就诊", "用药", "体检报告", "疫苗接种", "筛查"],
      required: true,
    },
    {
      key: "name",
      label: "项目名称",
      hint: "疾病、药物、疫苗或检查项目名称",
      required: true,
    },
    { key: "place", label: "机构" },
    {
      key: "note",
      label: "记录详情",
      hint: "例如，报告摘要、服用剂量或复查安排",
    },
  ],
} satisfies Record<string, HealthField[]>;

export type DimensionKind = keyof typeof dimensionFields;
export type DimensionValues = Record<string, string | number>;
export type DimensionDetails = { kind: DimensionKind; values: DimensionValues };

export function isDimension(kind: unknown): kind is DimensionKind {
  return typeof kind === "string" && Object.hasOwn(dimensionFields, kind);
}

export function validateDimension(
  kind: DimensionKind,
  raw: unknown,
):
  | { values: DimensionValues; error?: never }
  | { error: string; values?: never } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return { error: "记录格式不正确" };
  const fields: HealthField[] = dimensionFields[kind];
  const values: DimensionValues = {};
  const input = raw as Record<string, unknown>;
  if (Object.keys(input).some((key) => !fields.some((f) => f.key === key)))
    return { error: "记录字段不正确" };
  for (const field of fields) {
    const { key, label, options, unit, decimal } = field;
    const value =
      typeof input[key] === "string" ? input[key].trim() : input[key];
    if (value === undefined || value === "") {
      if (field.required)
        return { error: (options ? "请选择" : "请填写") + label };
      continue;
    }
    if (unit) {
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value <= 0 ||
        (!decimal && !Number.isSafeInteger(value))
      )
        return { error: label + "需要是" + (decimal ? "正数" : "正整数") };
      if (key === "minutes" && value > 1440)
        return { error: "单次时长不能超过 24 小时" };
    } else if (
      typeof value !== "string" ||
      value.length > HEALTH_TEXT_LIMIT ||
      (options && !options.includes(value))
    )
      return { error: label + "无效" };
    values[key] = value;
  }
  if (!Object.keys(values).length) return { error: "请至少填写一项" };
  if (kind === "body" && Boolean(values.systolic) !== Boolean(values.diastolic))
    return { error: "请同时填写收缩压和舒张压" };
  return { values };
}
