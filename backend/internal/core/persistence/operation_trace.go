package persistence

// DefaultOperationTraceValues 定义 Boundless 无界底座的轻量现场记忆键表。
// 各自治工坊（doc / media / sysgeek / engines）的私有键由各自 Contract() 自声明并注册。
var DefaultOperationTraceValues = map[string]string{
	"boundless.active_workshop": "",
}

// CoreNonPortableTraceKeys 标记仅限本机生效、不参与跨机同步的键。
var CoreNonPortableTraceKeys = []string{}
