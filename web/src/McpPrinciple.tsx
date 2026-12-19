import { Step } from "./ChatPrinciple";

export default function McpPrinciple() {
  return (
    <>
      <Step
        step="mcpDiscovery"
        title="1. 如何抓取工具？"
        guide="看 isActiveMcpServer 如何筛选连接，再看客户端怎样带上请求头、连接服务并读取工具清单。"
      >
        <p>
          MCP（模型上下文协议）让四格计划接入外部工具。以天气服务为例，点「抓取工具」后，四格计划会连接
          JSON 中的地址，通过 <code>tools/list</code>{" "}
          读取工具名称、说明和参数格式。此时还没有查询天气。
        </p>
        <p className="text-muted-foreground">
          只有已启用的 Streamable HTTP 服务会建立连接。SSE 和 stdio 仅保存配置。
        </p>
      </Step>
      <Step
        step="mcpPermissions"
        title="2. 哪些工具可用？"
        guide="mcpAllowedTools 先读取已保存的选择。再看连接变更时如何处理授权，以及聊天时如何按最新清单筛选。"
      >
        <p>
          勾选并保存后，四格计划会在聊天时对照最新清单，排除已下架或标为可写的工具。「读写未标明」表示服务没有声明是否只读，请只勾选你信任的工具。更换地址、协议或请求头会清除旧授权。
        </p>
        <p className="text-muted-foreground">
          只有项目指定的两个公共天气地址会默认勾选{" "}
          <code>weather.query_weather</code>
          ，前提是没有配置请求头，也没有保存过工具选择。取消勾选并保存即可停用。
        </p>
      </Step>
      <Step
        step="mcpDeclaration"
        title="3. 模型看到什么？"
        guide="看 prefix 如何拼接服务标识和工具名，再对照 description 和 parameters 找到说明和参数格式的来源。"
      >
        <p>
          模型根据工具名、说明和参数格式决定是否调用。四格计划用 JSON
          中的服务标识区分同名工具。比如服务标识是 <code>weather</code>
          ，就给工具名加上 <code>mcp__weather__</code>{" "}
          前缀，再把句点换成下划线。工具声明不包含连接地址和认证请求头。
        </p>
        <div className="grid gap-1 rounded-lg bg-muted p-3">
          <p>示例提问「杭州未来两天需要带伞吗？」</p>
          <p>
            模型可请求 <code>mcp__weather__weather_query_weather</code>
          </p>
          <p>
            调用参数 <code>{'{"city":"杭州","days":2}'}</code>
          </p>
        </div>
      </Step>
      <Step
        step="mcpCall"
        title="4. 谁来调用工具？"
        guide="对照 callTool 的 name 和 arguments，再看程序如何提取文本或结构化结果并限制长度。"
      >
        <p>
          模型提出调用请求后，四格计划通过 <code>tools/call</code> 把原名{" "}
          <code>weather.query_weather</code>{" "}
          和参数发给天气服务。服务返回预报，模型再据此回答是否需要带伞。
        </p>
        <p className="text-muted-foreground">
          四格计划优先取文本，没有文本时把结构化结果转成 JSON，最多保留 16,000
          个字符发给模型。可在聊天的「轨迹」中查看实际调用。
        </p>
      </Step>
    </>
  );
}
