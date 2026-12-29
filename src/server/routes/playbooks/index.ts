import { Router } from 'express'
import { asc } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { products } from '../../../../drizzle/schema.js'
import { requireDemosEnabled } from '../../middleware/demos.js'
import { requirePlaybooks } from '../../middleware/playbooks.js'
import { demoStepsRoutes } from './demoSteps.js'
import { demoUseCasesRoutes } from './demoUseCases.js'
import { demoDiscoveryRoutes } from './demoDiscovery.js'
import { demoObjectionsRoutes } from './demoObjections.js'
import { demoCompetitorsRoutes } from './demoCompetitors.js'
import { demoRescueRoutes } from './demoRescue.js'
import { demoRolesRoutes } from './demoRoles.js'
import { demoPainsRoutes } from './demoPains.js'
import { demoOutcomesRoutes } from './demoOutcomes.js'
import { demoPrepStepsRoutes } from './demoPrepSteps.js'
import { demoReviewChoicesRoutes } from './demoReviewChoices.js'
import { demoOpenQuestionsRoutes } from './demoOpenQuestions.js'
import { demoValueStatementsRoutes } from './demoValueStatements.js'
import { demoStoriesRoutes } from './demoStories.js'
import { docSourcesRoutes } from './docSources.js'
import { contentApprovalRoutes } from './approval.js'
import { productsRoutes } from './products.js'
import { productsImportRoutes } from './productsImport.js'
import { playbookSetupRoutes } from './setup.js'

// Playbooks (v1.504.0), mounted at /api/playbooks behind requireAuth: the demo
// content pages that used to sit under Playbooks → Demo Content. Not on
// adminRouter, whose blanket gate turns away anyone who is not an admin: a
// person only needs the "playbooks" page key (services/playbooks/access.ts).
// Each module carries the gate itself (Demos on, then the page key), so a
// route added here can't be left open.
export const playbooksRouter = Router()

// GET /api/playbooks/products: the products demo content hangs off, for the
// pages' product picker. Every product, whatever its team: demo content is
// app-wide. Names and demo status only; GET /products/catalog has the rest.
playbooksRouter.get('/products', requireDemosEnabled, requirePlaybooks, async (_req, res) => {
  const rows = await db.select({ id: products.id, name: products.name, demoStatus: products.demoStatus, isActive: products.isActive })
    .from(products).orderBy(asc(products.name))
  res.json({ data: rows, error: null, meta: {} })
})

// The product catalog and its CriteriaIQ import (v1.562.0): page key only, not
// the Demos switch, since the Log Activity form uses products too.
playbooksRouter.use(productsRoutes)
playbooksRouter.use(productsImportRoutes)
// The Setup Guide's counts (v1.591.0): page key only, like Products.
playbooksRouter.use(playbookSetupRoutes)
playbooksRouter.use(demoStepsRoutes)
playbooksRouter.use(demoUseCasesRoutes)
playbooksRouter.use(demoDiscoveryRoutes)
playbooksRouter.use(demoObjectionsRoutes)
playbooksRouter.use(demoCompetitorsRoutes)
playbooksRouter.use(demoRescueRoutes)
playbooksRouter.use(demoRolesRoutes)
playbooksRouter.use(demoPainsRoutes)
playbooksRouter.use(demoOutcomesRoutes)
playbooksRouter.use(demoReviewChoicesRoutes)
playbooksRouter.use(demoPrepStepsRoutes)
playbooksRouter.use(demoOpenQuestionsRoutes)
playbooksRouter.use(demoValueStatementsRoutes)
playbooksRouter.use(demoStoriesRoutes)
playbooksRouter.use(docSourcesRoutes)
playbooksRouter.use(contentApprovalRoutes)
