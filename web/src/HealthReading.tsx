import {
  ArrowUpRight,
  Footprints,
  HeartHandshake,
  MoonStar,
  Utensils,
} from "lucide-react";

const articles = [
  {
    icon: Footprints,
    title: "一周的运动，怎么分到每天？",
    explanation:
      "国家卫健委建议，健康成年人每周做 150～300 分钟中等强度的有氧运动。步行、骑车和游泳都可以，关键是活动的强度和累计时间。",
    example:
      "如果骑车能达到中等强度，每次骑 30 分钟，一周骑 5 天，就累计了 150 分钟。刚开始可以少骑一段，再逐渐增加。",
    source:
      "国家卫健委《中国公民健康素养——基本知识与技能释义》（2024 年版 PDF）",
    url: "https://www.nhc.gov.cn/xcs/c100122/202405/f251e896a50a49ff8c632b4b3da93126/files/1734001844015_12363.pdf",
  },
  {
    icon: MoonStar,
    title: "睡够了，为什么白天还困？",
    explanation:
      "美国 CDC 建议，18～60 岁的成年人每天至少睡 7 小时。即使时长足够，入睡困难、夜里反复醒来，也可能让人醒后仍觉得累。",
    example:
      "今晚试试睡前半小时关掉屏幕。明早记下夜里醒了几次、起床后精神如何。若经常睡不好，可以带着记录咨询医生。",
    source: "美国 CDC《About Sleep》（英文）",
    url: "https://www.cdc.gov/sleep/about/index.html",
  },
  {
    icon: Utensils,
    title: "果汁没加糖，也要少喝吗？",
    explanation:
      "果汁中天然存在的糖也算游离糖。即使包装写着“无添加糖”，大多数果汁的游离糖含量依然很高。",
    example:
      "如果早餐习惯喝一杯橙汁，可以换成一个橙子，口渴时喝水。再搭配燕麦或全麦面包，让食物种类更丰富。",
    source: "WHO《健康饮食》",
    url: "https://www.who.int/zh/news-room/fact-sheets/detail/healthy-diet",
  },
  {
    icon: HeartHandshake,
    title: "压力大时，怎么向朋友开口？",
    explanation:
      "心理健康也受周围环境和人际关系影响。能与他人建立联系、得到支持，有助于我们在遇到困难后恢复过来。",
    example:
      "试着把需要说具体一点。“这周事情有点多，今晚能陪我散散步吗？我只想找个人听我说说，先不用帮我想办法。”",
    source: "WHO《精神卫生》",
    url: "https://www.who.int/zh/news-room/fact-sheets/detail/mental-health-strengthening-our-response",
  },
];

export default function HealthReading() {
  return (
    <section className="health-education" aria-label="健康科普">
      <h2>健康科普</h2>
      <div>
        {articles.map(
          ({ icon: Icon, title, explanation, example, source, url }) => (
            <article key={url}>
              <h3>
                <Icon size={17} aria-hidden="true" />
                {title}
              </h3>
              <p>{explanation}</p>
              <p>{example}</p>
              <a href={url} target="_blank" rel="noopener noreferrer">
                {source}
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </article>
          ),
        )}
      </div>
    </section>
  );
}
