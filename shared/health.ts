import type { DimensionDetails } from "./healthDimensions.ts";
export const sleepQualities = ["很差", "较差", "一般", "不错", "很好"];
export const dreams = ["没印象", "做了梦", "做噩梦"];
export const energyLevels = ["疲惫", "一般", "精神好"];
export const moods = [
  "开心",
  "平静",
  "放松",
  "焦虑",
  "低落",
  "愤怒",
  "疲惫",
  "紧张",
];
export const stresses = ["较低", "中等", "较高"];
export const influences = [
  "工作",
  "学习",
  "家庭",
  "感情",
  "人际关系",
  "经济",
  "身体",
  "其他",
];
export const meals = ["早餐", "午餐", "晚餐", "加餐"];
export const foodTags = [
  "蔬菜",
  "水果",
  "蛋白质",
  "主食",
  "油炸",
  "甜食",
  "含糖饮料",
  "夜宵",
];
export const fullnessLevels = ["没吃饱", "刚刚好", "吃撑了"];
export const HEALTH_TEXT_LIMIT = 300;

export type HealthDetails =
  | DimensionDetails
  | {
      kind: "sleep";
      bedtime: string;
      quality: string;
      awakenings: number | null;
      dream: string;
      energy: string;
    }
  | {
      kind: "mood";
      mood: string;
      stress: string;
      factors: string[];
      note: string;
    }
  | {
      kind: "meal";
      meal: string;
      food: string;
      tags: string[];
      fullness: string;
      waterMl: number | null;
    };

export type HealthRecord = HealthDetails & {
  id: number;
  version: number;
  date: string;
  time: string;
};

export type HealthWeek = { end: string; records: HealthRecord[] };

export const healthNewsSource = "https://www.cochrane.org/zh-hans";

export const healthArticlePageSize = 10;

export interface HealthArticle {
  id: number;
  doi: string;
  title: string;
  url: string;
  date: string;
  category: string;
}

export interface HealthArticleContent {
  doi: string;
  pmid: string;
  citation: string;
  paragraphs: string[];
}

export interface HealthNews {
  checkedAt: string | null;
  counts: Record<string, number>;
  items: HealthArticle[];
}
