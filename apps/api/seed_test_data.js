const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding test data...');
  const passwordHash = await bcrypt.hash('Password123!', 10);

  // Create Org
  const org = await prisma.organization.create({
    data: { name: 'Demo Organization' }
  });
  console.log('Created Org:', org.id);

  // Create Users
  const owner = await prisma.user.create({
    data: {
      email: 'owner@test.com',
      name: 'Oliver Owner',
      passwordHash,
      memberships: {
        create: { orgId: org.id, role: 'OWNER' }
      }
    }
  });

  const admin = await prisma.user.create({
    data: {
      email: 'admin@test.com',
      name: 'Alice Admin',
      passwordHash,
      memberships: {
        create: { orgId: org.id, role: 'ADMIN' }
      }
    }
  });

  const viewer = await prisma.user.create({
    data: {
      email: 'viewer@test.com',
      name: 'Victor Viewer',
      passwordHash,
      memberships: {
        create: { orgId: org.id, role: 'VIEWER' }
      }
    }
  });
  console.log('Created Users: owner@test.com, admin@test.com, viewer@test.com');

  // Create Tasks
  const statuses = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'BLOCKED'];
  const priorities = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
  const categories = ['Engineering', 'Design', 'Marketing', 'Sales'];
  const users = [owner, admin, viewer];

  let taskCount = 0;
  for (const user of users) {
    for (let i = 0; i < 5; i++) {
      const status = statuses[Math.floor(Math.random() * statuses.length)];
      const priority = priorities[Math.floor(Math.random() * priorities.length)];
      const category = categories[Math.floor(Math.random() * categories.length)];
      
      await prisma.task.create({
        data: {
          title: `Task ${i + 1} for ${user.name}`,
          description: `This is a test task assigned to ${user.name} in the ${category} category.`,
          status,
          priority,
          category,
          tags: ['test', category.toLowerCase()],
          orgId: org.id,
          assigneeId: user.id,
          createdById: owner.id,
          activity: {
            create: {
              userId: owner.id,
              action: 'CREATED',
              details: { note: 'Created via seed script' }
            }
          }
        }
      });
      taskCount++;
    }
  }
  
  // Unassigned tasks
  for (let i = 0; i < 3; i++) {
      await prisma.task.create({
        data: {
          title: `Unassigned Task ${i + 1}`,
          description: `This is an unassigned test task.`,
          status: 'TODO',
          priority: 'MEDIUM',
          category: 'General',
          tags: ['test', 'unassigned'],
          orgId: org.id,
          createdById: owner.id,
          activity: {
            create: {
              userId: owner.id,
              action: 'CREATED',
              details: { note: 'Created via seed script' }
            }
          }
        }
      });
      taskCount++;
  }

  console.log(`Created ${taskCount} tasks.`);
  console.log('Seed completed successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
