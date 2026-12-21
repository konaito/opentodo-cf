import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'
import { createLabel } from '../../lib/labels'
import { workFeed } from '../../lib/myTurn'
import { createTask } from '../../lib/ops'
import { seedInbox, seeded, withSeed } from '../stories/fixtures'
import { MyTurnView } from './MyTurnView'
import { sampleItems } from './sampleItems'
import { WorkItemDetail } from './WorkItemPanel'

async function seedMyTurn() {
  await seedInbox()
  const decide = await createLabel({ name: 'Decide' })
  const together = await createLabel({ name: 'Together' })
  await createTask({ title: 'Choose the kitchen fitters', project_id: seeded.home, labels: [decide] })
  await createTask({ title: 'Draft the garden plan', project_id: seeded.home, labels: [together] })
  workFeed.set({ state: 'ready', reason: null, conversationsUrl: null, items: sampleItems(), truncated: false })
}

const meta: Meta = { title: 'Screens/My turn', ...withSeed(seedMyTurn) }
export default meta

function Column({ children }: { children: ReactNode }) {
  return <div className="-m-4 h-[48rem] overflow-y-auto bg-canvas">{children}</div>
}

export const List: StoryObj = { render: () => <Column><MyTurnView /></Column> }
export const Item: StoryObj = { render: () => <Column><WorkItemDetail item={sampleItems()[0]} /></Column> }
