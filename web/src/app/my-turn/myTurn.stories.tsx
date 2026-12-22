import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'
import { createLabel } from '../../lib/labels'
import type { ObservationView } from '../../lib/myTurn'
import { createTask } from '../../lib/ops'
import { answerRequests, seedInbox, seeded, withSeed } from '../stories/fixtures'
import { MyTurnView } from './MyTurnView'
import { sampleFailure, sampleItems } from '../stories/sampleWorkItems'
import { WorkItemDetail } from './WorkItemPanel'

async function seedMyTurn() {
  await seedInbox()
  const decide = await createLabel({ name: 'Decide' })
  const together = await createLabel({ name: 'Together' })
  await createTask({ title: 'Choose the kitchen fitters', project_id: seeded.home, labels: [decide] })
  await createTask({ title: 'Draft the garden plan', project_id: seeded.home, labels: [together] })
  answerRequests({ '/api/v1/my-turn': { body: { state: 'ready', conversationsUrl: null, items: [...sampleItems(), sampleFailure()], truncated: false } satisfies ObservationView } })
}

const meta: Meta = { title: 'Screens/My turn', ...withSeed(seedMyTurn) }
export default meta

function Column({ children }: { children: ReactNode }) {
  return <div className="-m-4 h-[48rem] overflow-y-auto bg-canvas">{children}</div>
}

export const List: StoryObj = { render: () => <Column><MyTurnView /></Column> }
export const Item: StoryObj = { render: () => <Column><WorkItemDetail item={sampleItems()[0]} /></Column> }
export const Failure: StoryObj = { render: () => <Column><WorkItemDetail item={sampleFailure()} /></Column> }
