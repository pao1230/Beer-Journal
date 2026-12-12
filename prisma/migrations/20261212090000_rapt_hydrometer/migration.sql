-- AlterTable
ALTER TABLE "BrewSession" ADD COLUMN "raptHydrometerId" TEXT,
ADD COLUMN "raptHydrometerName" TEXT;

-- CreateTable
CREATE TABLE "HydrometerReading" (
    "id" SERIAL NOT NULL,
    "brewSessionId" INTEGER NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "gravity" DOUBLE PRECISION,
    "temperature" DOUBLE PRECISION,
    "battery" DOUBLE PRECISION,

    CONSTRAINT "HydrometerReading_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HydrometerReading_brewSessionId_recordedAt_key" ON "HydrometerReading"("brewSessionId", "recordedAt");

-- AddForeignKey
ALTER TABLE "HydrometerReading" ADD CONSTRAINT "HydrometerReading_brewSessionId_fkey" FOREIGN KEY ("brewSessionId") REFERENCES "BrewSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
