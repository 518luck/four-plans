SETUP_CMD ?= pnpm install --frozen-lockfile
BUILD_CMD ?= pnpm build
TEST_CMD ?= pnpm test
UI_TEST_CMD ?=
RELEASE_CMD ?=

.DEFAULT_GOAL := help
.PHONY: help setup check build test test-ui release deploy-sandbox

require-command = $(if $(strip $($(1))),,$(error make $@ 未配置 $(1)))

help:
	@printf '%s\n' \
	  'setup    按锁文件安装工作区依赖' \
	  'check    检查前端与 Worker 的 TypeScript 类型' \
	  'build    构建前端到 web/dist/' \
	  'test     运行前端与 Workers/D1 测试' \
	  'deploy-sandbox  同步发布京东云沙盒镜像和执行脚本并自检' \
	  'test-ui  运行浏览器测试（需配置 UI_TEST_CMD）' \
	  'release  生成发布包（需配置 RELEASE_CMD）'

setup:
	$(if $(strip $(SETUP_CMD)),$(SETUP_CMD),:)

check:
	pnpm check

build:
	$(call require-command,BUILD_CMD)
	$(BUILD_CMD)

test:
	$(call require-command,TEST_CMD)
	$(TEST_CMD)

test-ui:
	$(call require-command,UI_TEST_CMD)
	$(UI_TEST_CMD)

release:
	$(call require-command,RELEASE_CMD)
	$(RELEASE_CMD)

deploy-sandbox:
	python3 -u sandbox/deploy.py
