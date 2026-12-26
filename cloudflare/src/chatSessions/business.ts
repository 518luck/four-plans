import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { ChatRun } from "../../../shared/chatRuns";
import { withAgentPlugin } from "../agent/runtime";
import { queuedInput } from "./queue";

type Followup = NonNullable<ReturnType<typeof queuedInput>>;
type Prepared = {
  agent: Agent;
  expected?: string;
  enqueue: () => Promise<void>;
};
type Outcome = { ok: boolean; publish: (next?: ChatRun) => void };

export type ExecuteTurn = (prepared: Prepared) => Promise<void>;

// sendAiChatMessage prepares the request, waits inside runAgent, then commits
// the reply to D1. Only AgentLoop claims prompts and drives the model.
export async function runSession(
  prepare: (
    input: Followup | undefined,
    execute: ExecuteTurn,
  ) => {
    info: () => ChatRun | undefined;
    saved: Promise<Outcome>;
  },
  release: () => Promise<void>,
) {
  function bind(input?: Followup) {
    const ready = Promise.withResolvers<Prepared | undefined>();
    const end = Promise.withResolvers<void>();
    const work = prepare(input, (prepared) => {
      ready.resolve(prepared);
      return end.promise;
    });
    // Validation failures and transient sends never enter the persistent loop.
    const saved = work.saved.finally(() => ready.resolve(undefined));
    return {
      info: work.info,
      ready: ready.promise,
      end,
      saved,
    };
  }

  let current = bind();
  let previous: Outcome | undefined;
  try {
    const initial = await current.ready;
    if (!initial) return;
    const { agent, enqueue } = initial;
    let owner = current;
    // One scoped Cordis plugin for the entire queue. The agent can outlive
    // this batch when there is a paused inbox. Dispose its listeners as a unit.
    await withAgentPlugin(agent.ctx, "four-plans-chat", subscribe, async () => {
      await enqueue();
      await agent.whenIdle();
    });
    function subscribe(ctx: Context) {
      ctx.on(
        "session/event",
        (session, event) => {
          if (session !== agent.session) return;
          if (event.type === "turn/start") {
            owner = current;
            const info = current.info();
            if (previous && info) {
              previous.publish(info);
              previous = undefined;
            }
          }
          // Errors and cancellation bypass the normal stopping hook. A
          // successful turn can already have prepared its successor here.
          if (event.type === "turn/end") owner.end.resolve();
        },
        { global: true },
      );
      ctx.on(
        "agent/turn-stopping",
        async (event) => {
          if (event.agent !== agent || agent.inbox.nextStep.length) return;
          current.end.resolve();
          const saved = await current.saved;
          if (!saved.ok) throw new Error("本轮未能提交，停止后续生成");
          const head = agent.inbox.nextTurn[0];
          if (!head) return;
          const input = queuedInput(head, agent.id);
          if (!input) throw new Error("无法确认排队消息归属");
          // AgentLoop captures the model and tools before agent/pre-step.
          // Load the next context here, leaving the inbox entirely to DSH.
          previous = saved;
          current = bind(input);
          await current.ready;
        },
        { global: true },
      );
      ctx.on(
        "agent/pre-step",
        async (event, next) => {
          if (event.agent === agent && event.step === 1) {
            const prepared = await current.ready;
            // Throw before step/start so DSH returns an unadmitted claim.
            if (
              !prepared ||
              (prepared.expected &&
                !event.messages.some((m) => m.id === prepared.expected))
            )
              throw new Error("无法准备排队消息，已暂停发送");
          }
          return next();
        },
        { global: true },
      );
    }
  } catch (error) {
    current.end.reject(error);
  } finally {
    current.end.resolve();
    const saved = await current.saved.finally(release);
    previous?.publish();
    saved.publish();
  }
}
