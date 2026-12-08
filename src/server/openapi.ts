import { APP_VERSION, CLI_NAME } from '../domain/version.ts';

export function buildOpenApiSpec(serverUrl: string = 'http://127.0.0.1:3456') {
  const taskSchema = {
    type: 'object',
    required: [
      'id',
      'title',
      'deadline',
      'status',
      'previousActiveStatus',
      'queueOrder',
      'createdAt',
      'updatedAt',
      'completedAt',
    ],
    properties: {
      id: { type: 'string', description: '任务唯一 ID（也支持唯一前缀查询）' },
      title: { type: 'string', description: '任务标题' },
      deadline: {
        type: 'string',
        description:
          '截止日期或时间：支持纯日期 YYYY-MM-DD（不设具体时间）或 RFC 3339 时间戳（精确到分钟/秒，含时区偏移）',
        example: '2026-12-07T18:00:00+08:00',
      },
      status: {
        type: 'string',
        enum: ['todo', 'in_progress', 'blocked', 'in_review', 'done'],
        description: '任务状态：待开始 / 进行中 / 阻塞 / 待验收 / 已完成',
      },
      previousActiveStatus: {
        type: 'string',
        enum: ['todo', 'in_progress', 'blocked', 'in_review'],
        description: '完成前的活跃状态，取消完成时自动恢复',
      },
      queueOrder: {
        type: ['integer', 'null'],
        minimum: 0,
        description: '插队优先顺位（0 为首位）；null 表示按截止时间自动排序',
      },
      parentId: {
        type: 'string',
        description:
          '可选父任务 ID（设置后成为该父任务的一等公民子任务，支持完整 5 态、Markdown 详情、截止时间与独立 AI 调度，限 1 层嵌套）',
      },
      project: {
        type: 'string',
        description: '可选所属项目名称（Project -> Milestone -> Task -> Subtask）',
      },
      workItem: {
        type: 'string',
        description: '可选所属里程碑名称（API 同时接受 milestone 作为别名，建议格式如 M1 Auth）',
      },
      details: {
        type: 'string',
        description: '任务背景说明、验收标准与进展备注（Markdown）',
      },
      plan: {
        type: 'string',
        description:
          '面向 AI 开发的详细执行计划（架构决策、改动文件、实施步骤与验证清单，Markdown）',
      },
      subtasks: {
        type: 'array',
        description: '任务子任务清单（Subtasks）',
        items: { $ref: '#/components/schemas/TaskSubtask' },
      },
      attachments: {
        type: 'array',
        description: '任务关联的图片或文件附件列表',
        items: { $ref: '#/components/schemas/TaskAttachment' },
      },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
      completedAt: { type: ['string', 'null'], format: 'date-time' },
    },
  };

  const errorSchema = {
    type: 'object',
    required: ['error'],
    properties: {
      error: {
        type: 'object',
        required: ['code', 'message'],
        properties: {
          code: { type: 'string' },
          message: { type: 'string' },
          details: {},
        },
      },
    },
  };

  const idParam = {
    name: 'id',
    in: 'path',
    required: true,
    description: '任务 ID 或唯一前缀',
    schema: { type: 'string' },
  };

  return {
    openapi: '3.1.0',
    info: {
      title: 'Project Schedule API',
      version: APP_VERSION,
      description:
        '项目排期 To Do List REST API。支持精确到时间的截止日期排序、插队优先队列、任务状态流转与统计查询，适合 AI Agent 与自动化脚本调用。',
    },
    servers: [{ url: serverUrl, description: 'Local Schedule API Server' }],
    paths: {
      '/health': {
        get: {
          operationId: 'healthCheck',
          summary: '服务健康检查',
          responses: {
            '200': {
              description: '服务正常',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      ok: { type: 'boolean' },
                      timestamp: { type: 'string', format: 'date-time' },
                      dataFile: { type: 'string', description: '当前生效的排期数据文件绝对路径' },
                      defaultDataFile: {
                        type: 'string',
                        description: '标准默认数据文件路径（~/.project-schedule/schedule.json）',
                      },
                      storageSource: {
                        type: 'string',
                        enum: ['flag', 'env', 'config', 'default'],
                        description: '数据路径解析来源',
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/storage': {
        get: {
          operationId: 'getStorageInfo',
          summary: '获取当前生效的数据文件存储位置与配置来源',
          responses: {
            '200': {
              description: '当前存储配置',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      dataFile: { type: 'string' },
                      defaultDataFile: { type: 'string' },
                      configFile: { type: 'string' },
                      source: { type: 'string', enum: ['flag', 'env', 'config', 'default'] },
                      exists: { type: 'boolean' },
                      taskCount: { type: 'integer' },
                    },
                  },
                },
              },
            },
          },
        },
        put: {
          operationId: 'updateStorageLocation',
          summary:
            '设置或重置数据存储文件路径（立即生效并持久化至 ~/.project-schedule/config.json）',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['dataFile'],
                  properties: {
                    dataFile: {
                      type: ['string', 'null'],
                      description: '自定义 JSON 文件路径（支持 ~/...）；传 null 重置为默认路径',
                      example: '~/Documents/schedule.json',
                    },
                    migrate: {
                      type: 'boolean',
                      default: true,
                      description: '目标文件尚不存在时，是否复制当前任务过去',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: '已切换数据文件并返回新文件下的任务列表',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      dataFile: { type: 'string' },
                      defaultDataFile: { type: 'string' },
                      configFile: { type: 'string' },
                      source: { type: 'string', enum: ['flag', 'env', 'config', 'default'] },
                      migrated: { type: 'boolean' },
                      tasks: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/ScheduleTask' },
                      },
                      count: { type: 'integer' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/stats': {
        get: {
          operationId: 'getScheduleStats',
          summary: '获取排期统计摘要',
          responses: {
            '200': {
              description: '统计摘要',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      stats: {
                        type: 'object',
                        properties: {
                          total: { type: 'integer' },
                          active: { type: 'integer' },
                          inProgress: { type: 'integer' },
                          todo: { type: 'integer' },
                          done: { type: 'integer' },
                          queued: { type: 'integer' },
                          overdue: { type: 'integer' },
                          dueToday: { type: 'integer' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/events': {
        get: {
          operationId: 'streamTaskEvents',
          summary: '订阅实时变更事件流（Server-Sent Events），任一端修改任务时即时推送',
          responses: {
            '200': {
              description: 'SSE 事件流（event: connected / tasks_changed）',
              content: {
                'text/event-stream': {
                  schema: { type: 'string' },
                },
              },
            },
          },
        },
      },
      '/api/v1/attachments': {
        post: {
          operationId: 'uploadAttachment',
          summary: '上传任务图片或文件附件至数据目录旁的 attachments/ 文件夹',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name', 'dataBase64'],
                  properties: {
                    name: { type: 'string' },
                    mimeType: { type: 'string' },
                    dataBase64: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: '附件上传成功',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      attachment: { $ref: '#/components/schemas/TaskAttachment' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/attachments/{fileName}': {
        get: {
          operationId: 'getAttachment',
          summary: '读取已上传的任务附件二进制内容',
          parameters: [
            {
              name: 'fileName',
              in: 'path',
              required: true,
              schema: { type: 'string' },
            },
          ],
          responses: {
            '200': { description: '附件内容' },
            '404': { description: '附件不存在' },
          },
        },
      },
      '/api/v1/tasks': {
        get: {
          operationId: 'listTasks',
          summary: '查询排期任务列表（已按插队优先 + 截止时间升序排好）',
          parameters: [
            {
              name: 'filter',
              in: 'query',
              schema: {
                type: 'string',
                enum: ['all', 'active', 'in_progress', 'blocked', 'in_review', 'todo', 'done'],
              },
            },
            {
              name: 'status',
              in: 'query',
              schema: {
                type: 'string',
                enum: ['todo', 'in_progress', 'blocked', 'in_review', 'done'],
              },
            },
            {
              name: 'queued',
              in: 'query',
              schema: { type: 'boolean' },
              description: 'true 仅返回插队任务，false 仅返回非插队任务',
            },
            {
              name: 'project',
              in: 'query',
              schema: { type: 'string' },
              description: '按项目筛选（传 __none__ 筛选未归类任务）',
            },
            {
              name: 'milestone',
              in: 'query',
              schema: { type: 'string' },
              description: '按里程碑筛选（别名 workItem；传 __none__ 筛选直挂项目的任务）',
            },
            {
              name: 'q',
              in: 'query',
              schema: { type: 'string' },
              description: '按标题关键词模糊筛选',
            },
          ],
          responses: {
            '200': {
              description: '排序后的任务列表',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      tasks: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/ScheduleTask' },
                      },
                      count: { type: 'integer' },
                      dataFile: { type: 'string', description: '服务端当前使用的排期数据文件路径' },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          operationId: 'createTask',
          summary: '新建排期任务',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['title'],
                  properties: {
                    title: { type: 'string', minLength: 1 },
                    deadline: {
                      type: 'string',
                      description:
                        '可选（不传默认当天 YYYY-MM-DD）；支持 ISO 8601 时间（2026-12-08T18:00+08:00 / 2026-12-08T18:00）、日期（2026-12-08）或相对时间（+30m / +2h / +3d）',
                      example: '+2h',
                    },
                    status: {
                      type: 'string',
                      enum: ['todo', 'in_progress', 'blocked', 'in_review'],
                      default: 'todo',
                    },
                    project: { type: 'string', description: '可选所属项目' },
                    milestone: {
                      type: 'string',
                      description: '可选所属里程碑（与 workItem 等价，建议格式 M1 Auth）',
                    },
                    workItem: { type: 'string', description: 'milestone 字段兼容别名' },
                    details: {
                      type: 'string',
                      description: '可选任务背景说明/验收标准（Markdown）',
                    },
                    plan: {
                      type: 'string',
                      description: '可选面向 AI 开发的详细执行计划（Markdown）',
                    },
                    jumpToFront: {
                      type: 'boolean',
                      default: false,
                      description: '为 true 时创建后直接置顶插队到首位',
                    },
                  },
                },
              },
            },
          },
          responses: {
            '201': {
              description: '创建成功',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { task: { $ref: '#/components/schemas/ScheduleTask' } },
                  },
                },
              },
            },
            '400': {
              description: '参数校验失败',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
              },
            },
          },
        },
      },
      '/api/v1/tasks/clear-completed': {
        post: {
          operationId: 'clearCompletedTasks',
          summary: '清空所有已完成任务',
          responses: {
            '200': {
              description: '清理结果',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      removedCount: { type: 'integer' },
                      tasks: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/ScheduleTask' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/tasks/{id}': {
        get: {
          operationId: 'getTask',
          summary: '获取单条任务详情',
          parameters: [idParam],
          responses: {
            '200': {
              description: '任务详情',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { task: { $ref: '#/components/schemas/ScheduleTask' } },
                  },
                },
              },
            },
            '404': {
              description: '任务不存在',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
              },
            },
          },
        },
        patch: {
          operationId: 'updateTask',
          summary: '局部更新任务标题、截止时间或状态',
          parameters: [idParam],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    title: { type: 'string', minLength: 1 },
                    deadline: { type: 'string', example: '+4h' },
                    status: {
                      type: 'string',
                      enum: ['todo', 'in_progress', 'blocked', 'in_review', 'done'],
                    },
                    project: { type: ['string', 'null'] },
                    milestone: { type: ['string', 'null'] },
                    workItem: { type: ['string', 'null'] },
                    details: { type: 'string' },
                    plan: { type: 'string', description: '详细执行计划（传空字符串清空）' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: '更新成功',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { task: { $ref: '#/components/schemas/ScheduleTask' } },
                  },
                },
              },
            },
          },
        },
        delete: {
          operationId: 'deleteTask',
          summary: '删除任务',
          parameters: [idParam],
          responses: {
            '200': {
              description: '已删除任务',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { deleted: { $ref: '#/components/schemas/ScheduleTask' } },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/tasks/{id}/status': {
        post: {
          operationId: 'setTaskStatus',
          summary: '变更任务状态（todo / in_progress / done）',
          parameters: [idParam],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['status'],
                  properties: {
                    status: {
                      type: 'string',
                      enum: ['todo', 'in_progress', 'blocked', 'in_review', 'done'],
                    },
                    note: { type: 'string', description: '可选状态变更说明（追加到任务详情日志）' },
                    ifUnmodifiedSince: {
                      type: 'string',
                      description:
                        '乐观锁 updatedAt，防止覆盖人工修改（冲突返回 409 CONFLICT_MODIFIED）',
                    },
                  },
                },
              },
            },
          },
          responses: { '200': { description: '状态已更新' } },
        },
      },
      '/api/v1/tasks/{id}/toggle': {
        post: {
          operationId: 'toggleTaskCompletion',
          summary: '切换任务完成状态（对应 Checkbox）',
          parameters: [idParam],
          responses: { '200': { description: '切换成功' } },
        },
      },
      '/api/v1/tasks/{id}/jump': {
        post: {
          operationId: 'jumpTaskInQueue',
          summary: '将任务插队到优先队列（默认首位 0）',
          parameters: [idParam],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { position: { type: 'integer', minimum: 0, default: 0 } },
                },
              },
            },
          },
          responses: { '200': { description: '插队成功' } },
        },
      },
      '/api/v1/tasks/{id}/release': {
        post: {
          operationId: 'releaseTaskFromQueue',
          summary: '取消插队，恢复按截止时间自动排期',
          parameters: [idParam],
          responses: { '200': { description: '已恢复自动排期' } },
        },
      },
      '/api/v1/tasks/{id}/move': {
        post: {
          operationId: 'moveQueuedTask',
          summary: '在插队优先队列内上移（-1）或下移（1）一位',
          parameters: [idParam],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['delta'],
                  properties: { delta: { type: 'integer', enum: [-1, 1] } },
                },
              },
            },
          },
          responses: { '200': { description: '顺位已更新' } },
        },
      },
    },
    components: {
      schemas: {
        ScheduleTask: taskSchema,
        TaskSubtask: {
          type: 'object',
          required: ['id', 'title', 'completed', 'createdAt'],
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            completed: { type: 'boolean' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        TaskAttachment: {
          type: 'object',
          required: ['id', 'name', 'mimeType', 'size', 'url', 'createdAt'],
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            mimeType: { type: 'string' },
            size: { type: 'integer' },
            url: { type: 'string' },
            storageFileName: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        ErrorResponse: errorSchema,
      },
    },
  };
}

export function renderApiDocsHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Project Schedule API Reference</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif; background: #f5f5f2; color: #18181b; max-width: 820px; margin: 40px auto; padding: 0 20px; line-height: 1.6; }
    .card { background: #fff; border: 1px solid #e6e5df; border-radius: 12px; padding: 20px; margin-top: 16px; }
    code { background: #f3f3ef; padding: 2px 6px; border-radius: 5px; font-size: 13px; }
    .row { display: flex; gap: 10px; padding: 8px 0; border-bottom: 1px solid #f0efe9; align-items: baseline; }
    .row:last-child { border-bottom: 0; }
    .method { font-weight: 600; font-size: 12px; width: 64px; color: #1d4ed8; }
    a { color: #1d4ed8; text-decoration: none; }
  </style>
</head>
<body>
  <h1>Project Schedule API (v${APP_VERSION})</h1>
  <p>CLI：<code>${CLI_NAME}</code> · OpenAPI 3.1.0 JSON：<a href="/openapi.json"><code>/openapi.json</code></a> · 健康检查：<a href="/health"><code>/health</code></a></p>
  <div class="card">
    <div class="row"><span class="method">GET</span><code>/api/v1/tasks</code><span>列出排期任务（支持 filter / status / queued / q）</span></div>
    <div class="row"><span class="method">POST</span><code>/api/v1/tasks</code><span>新建任务（deadline 支持 ISO 时间或 +2h / +30m / +3d）</span></div>
    <div class="row"><span class="method">GET</span><code>/api/v1/tasks/:id</code><span>查看任务详情（支持 ID 前缀）</span></div>
    <div class="row"><span class="method">PATCH</span><code>/api/v1/tasks/:id</code><span>更新标题、截止时间或状态</span></div>
    <div class="row"><span class="method">DELETE</span><code>/api/v1/tasks/:id</code><span>删除任务</span></div>
    <div class="row"><span class="method">POST</span><code>/api/v1/tasks/:id/status</code><span>变更状态（todo / in_progress / done）</span></div>
    <div class="row"><span class="method">POST</span><code>/api/v1/tasks/:id/toggle</code><span>切换完成 Checkbox</span></div>
    <div class="row"><span class="method">POST</span><code>/api/v1/tasks/:id/jump</code><span>任务插队（默认首位 0）</span></div>
    <div class="row"><span class="method">POST</span><code>/api/v1/tasks/:id/release</code><span>取消插队，恢复按截止时间排序</span></div>
    <div class="row"><span class="method">POST</span><code>/api/v1/tasks/:id/move</code><span>插队队列内上移 (-1) / 下移 (1)</span></div>
    <div class="row"><span class="method">POST</span><code>/api/v1/tasks/clear-completed</code><span>清理已完成任务</span></div>
    <div class="row"><span class="method">GET</span><code>/api/v1/stats</code><span>获取排期统计摘要</span></div>
  </div>
</body>
</html>`;
}
