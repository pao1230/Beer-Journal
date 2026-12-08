-- CreateEnum
CREATE TYPE "BeverageKind" AS ENUM ('BEER', 'MEAD');

-- AlterEnum
ALTER TYPE "BrewStatus" ADD VALUE 'AGING';

-- AlterEnum
ALTER TYPE "StepType" ADD VALUE 'MUST_PREP';
ALTER TYPE "StepType" ADD VALUE 'RACKING';
ALTER TYPE "StepType" ADD VALUE 'STABILIZING';
ALTER TYPE "StepType" ADD VALUE 'AGING';

-- AlterTable
ALTER TABLE "Recipe" ADD COLUMN     "kind" "BeverageKind" NOT NULL DEFAULT 'BEER';
