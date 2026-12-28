import table from 'virtual:prosperokit-class-table'
import { setClassResolver, startNative } from '@prosperokit/react'
import { createResolver } from '@prosperokit/tailwind/runtime'
import { listenForCues } from './lib/sounds'
import { getRouter } from './router'
import { startInstance } from './start'

setClassResolver(createResolver(table))
listenForCues()
startNative({ getRouter, startInstance })
