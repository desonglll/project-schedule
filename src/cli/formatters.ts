import { describeDeadline } from '../domain/deadline.ts';
import { isTaskQueued, type ScheduleTask, TASK_STATUS_LABELS } from '../domain/task.ts';
import type { ScheduleStats } from '../server/service.ts';

export function formatTaskLine(task: ScheduleTask, now: Date = new Date()): string {
  const checkbox = task.status === 'done' ? '[x]' : task.status === 'in_progress' ? '[~]' : '[ ]';
  const queueTag = isTaskQueued(task) ? ` #${(task.queueOrder ?? 0) + 1}` : '';
  const meta = describeDeadline(task.deadline, now);
  const shortId = task.id.length > 10 ? task.id.slice(0, 8) : task.id;
  const statusLabel = TASK_STATUS_LABELS[task.status];
  return `${checkbox}${queueTag} ${shortId} | ${meta.compactLabel} (${meta.relativeLabel}) | ${statusLabel} | ${task.title}`;
}

export function formatTaskList(tasks: readonly ScheduleTask[], now: Date = new Date()): string {
  if (tasks.length === 0) {
    return '暂无匹配的排期任务。';
  }
  return tasks.map((task) => formatTaskLine(task, now)).join('\n');
}

export function formatStatsText(stats: ScheduleStats): string {
  return [
    `总计: ${stats.total} | 未完成: ${stats.active} | 已完成: ${stats.done}`,
    `进行中: ${stats.inProgress} | 待开始: ${stats.todo} | 插队优先: ${stats.queued}`,
    `今日到期: ${stats.dueToday} | 已逾期: ${stats.overdue}`,
  ].join('\n');
}

export const CLI_HELP_TEXT = `sch — Project Schedule CLI (项目排期命令行工具，支持人类与 AI 调用)

用法:
  sch <command> [args] [options]

全局选项:
  --json                 以结构化 JSON 输出（推荐 AI 调用）
  --data <path>          指定本地数据文件（默认 ~/.project-schedule/schedule.json 或 SCHEDULE_DATA_FILE）
  --api <url>            通过远程/本地 HTTP API 执行（如 http://127.0.0.1:3456 或 SCHEDULE_API_URL）
  -v, --version          显示版本号
  -h, --help             显示帮助信息

命令列表:
  list                   列出排期任务（默认按插队优先 + 截止时间升序）
                         选项: --filter all|active|in_progress|todo|done  --status <status>  --queued  --q <关键词>
  add <title>            新建任务
                         选项: --deadline <iso|+2h|+30m|+3d> (必填)  --status todo|in_progress  --jump
  get <id>               查看单条任务详情（支持唯一 ID 前缀）
  edit <id>              编辑任务（--title <标题>  --deadline <时间>  --status <状态>）
  status <id> <status>   变更状态（todo | in_progress | done）
  done <id>              标记为已完成
  reopen <id>            重新打开任务（恢复为完成前的状态）
  toggle <id>            切换完成 Checkbox
  jump <id>              将任务插队（--position <0-based>，默认 0 首位）
  release <id>           取消插队，恢复按截止时间自动排期
  move <id> <up|down>    在插队优先队列内上移/下移一位
  delete <id>            删除任务
  clear-completed        清理所有已完成任务
  stats                  查看排期统计摘要
  path [set <p>|reset]   查看、设置或重置自定义数据文件路径（持久化到 config.json）
  export md [--out <p>]  导出 Markdown（指定 --out 时同步复制全部附件到 attachments/）
  import md <file>       从 Markdown 文件导入任务（默认追加，--replace 覆盖）
  openapi                导出 OpenAPI 3.1.0 JSON（可选 --out <path>）
  serve                  启动本地 Web UI 与 REST API 服务（--port 3456 --host 127.0.0.1）
                         后台常驻: sch serve --daemon [--open] | sch serve status | sch serve stop | sch serve restart | sch serve logs
  update [vX.Y.Z]        检查并升级 sch 到最新版本（支持 --check / --force / --out <路径>）

示例:
  sch add "联调支付回调" --deadline +2h --jump --json
  sch list --filter active --json
  sch status starter-2 in_progress --json
  sch jump starter-3 --json
  sch openapi --out openapi.json
`;
