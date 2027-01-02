// 查看器库的 setWasmSource 只在首次初始化前生效。开发态热更新会重新执行
// 查看器模块，而库内的 WASM 状态保留；react-docx 此时再次配置会抛错，
// 首次配置的来源仍然有效，因此忽略这个特定的重复配置错误。
const alreadyInitialized =
  "react-docx: setWasmSource must be called before the first parse/serialize call initializes WASM";

export function configureWasmSource(configure: () => void) {
  try {
    configure();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith(alreadyInitialized))
      return;
    throw error;
  }
}
