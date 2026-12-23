import type { Meta, StoryObj } from '@storybook/react-vite'
import type { Label, Project, Task } from '../../lib/types'
import { PhoneFrame } from '../stories/frame'
import { noop } from '../stories/sample'
import { PhoneTaskRow } from './PhoneTaskRow'

// The app's task row drawn for a phone (phone-all-screens D3): what a screen gives its rows, in the phone row.
const meta: Meta = { title: 'Phone/Screens/Task row' }
export default meta

const task = (patch: Partial<Task>) => ({ id: 't1', title: 'Send the invoice to Northwind', priority: 2, labels: [], due: { date: '2026-10-12' }, recurrence: 'every month', ...patch }) as unknown as Task
const work = { id: 'p1', name: 'Work', color: '#3b82c4' } as unknown as Project

export const Rows: StoryObj = {
  name: 'As a screen gives them',
  render: () => (
    <PhoneFrame height={300}>
      <div data-phone-list className="px-4 pt-3">
        <ul>
          <PhoneTaskRow selected={false} task={task({})} project={work} showProject progress={{ done: 1, total: 3 }} onToggle={noop} onOpen={noop} />
          <PhoneTaskRow selected={false} showProject={false} task={task({ id: 't2', title: 'Plan the launch day', due: undefined, recurrence: undefined, priority: 4 })} hasChildren collapsed={false} onToggleCollapse={noop} onToggle={noop} onOpen={noop} />
          <PhoneTaskRow selected={false} showProject={false} task={task({ id: 't3', title: 'Book the room', due: undefined, recurrence: undefined, priority: 4 })} depth={1} onToggle={noop} onOpen={noop} />
          <PhoneTaskRow selected={false} showProject={false} task={task({ id: 't4', title: 'A task you may only read', due: undefined, recurrence: undefined, priority: 4 })} readOnly onToggle={noop} onOpen={noop} />
        </ul>
      </div>
    </PhoneFrame>
  ),
}

const errand = { id: 'l1', name: 'Errand' } as unknown as Label
const plain = { due: undefined, recurrence: undefined, priority: 4 } as const

export const MadeByAnAgent: StoryObj = {
  name: 'Made by an agent',
  render: () => (
    <PhoneFrame height={420}>
      <div data-phone-list className="px-4 pt-3">
        <ul>
          <PhoneTaskRow selected={false} showProject={false} task={task({ ...plain, id: 'a1', title: 'A task a person made' })} onToggle={noop} onOpen={noop} />
          <PhoneTaskRow selected={false} showProject={false} task={task({ ...plain, id: 'a2', title: 'Look at the failed backup', agent_name: 'Night watch' })} onToggle={noop} onOpen={noop} />
          <PhoneTaskRow selected={false} project={work} showProject labels={[errand]} task={task({ ...plain, id: 'a3', title: 'Renew the certificate', due: { date: '2026-10-12' }, agent_name: 'Night watch' })} onToggle={noop} onOpen={noop} />
          <PhoneTaskRow selected={false} project={work} showProject labels={[errand]} progress={{ done: 1, total: 3 }} task={task({ id: 'a4', title: 'Four facts and a long name', agent_name: 'Nightly infrastructure watch for the storage cluster' })} onToggle={noop} onOpen={noop} />
          <PhoneTaskRow selected={false} showProject={false} task={task({ ...plain, id: 'a5', title: 'Only a long name', agent_name: 'Nightly infrastructure watch for the storage cluster' })} onToggle={noop} onOpen={noop} />
        </ul>
      </div>
    </PhoneFrame>
  ),
}
