# Markdown 语法样例

**粗体**、*斜体*、***粗斜体***、~~删除线~~、`inline()` 和 \*转义星号\*。

## 列表

- 第一项
  - 嵌套项
- 第二项

3. 从三开始
4. 第四项

- [x] 已完成
- [ ] 未完成

## 段落与引用

第一行后有硬换行。\
这一行紧接上一行。

> 一级引用
>
> > 嵌套引用

---

## 链接、代码与表格

[查看计划](https://example.test/plans "计划链接")

```ts
const day = 1;
```

~~~text
波浪线围栏
~~~

    缩进代码

| 项目 | 数量 | 状态 |
| :--- | ---: | :--: |
| 计划 | 2 | 完成 |

下划线式标题
------------

## 图片、引用链接与脚注

![示例图](/favicon.svg "本地图片")

[引用链接][plans] 和 <https://example.test/auto>。

https://example.test/autolink

[plans]: https://example.test/reference

这句话带脚注。[^note]

[^note]: 脚注说明。

<b>原文 HTML</b>
