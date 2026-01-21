#!/usr/bin/env python3
"""
Seed data script for Daryana Couture Ops
Run this to populate the database with sample data for testing
"""

import asyncio
import sys
from datetime import datetime, timedelta
from pathlib import Path

# Add parent directory to path to import from server
sys.path.append(str(Path(__file__).parent))

from server import (
    db, User, Client, Order, MeasurementVersion, Fitting, ProductionStage, 
    Payment, Delivery, hash_password, UserRole, OrderStatus, ApprovalStatus,
    ProductionStageStatus, PaymentMethod, DeliveryStatus
)

async def clear_database():
    """Clear all collections"""
    print("🗑️  Clearing database...")
    collections = [
        'users', 'clients', 'orders', 'measurement_versions', 
        'fittings', 'production_stages', 'payments', 'deliveries', 'attachments'
    ]
    
    for collection_name in collections:
        collection = db[collection_name]
        await collection.delete_many({})
        print(f"   Cleared {collection_name}")

async def seed_users():
    """Create sample users with different roles"""
    print("👥 Creating users...")
    
    users = [
        {
            "name": "Sarah Johnson",
            "email": "admin@daryanacouture.com",
            "phone": "+1-555-0101",
            "role": UserRole.ADMIN,
            "password": "admin123"
        },
        {
            "name": "Maria Rodriguez",
            "email": "designer@daryanacouture.com",
            "phone": "+1-555-0102", 
            "role": UserRole.DESIGNER,
            "password": "designer123"
        },
        {
            "name": "James Wilson",
            "email": "production@daryanacouture.com",
            "phone": "+1-555-0103",
            "role": UserRole.PRODUCTION_LEAD,
            "password": "production123"
        },
        {
            "name": "Emily Chen",
            "email": "coordinator@daryanacouture.com",
            "phone": "+1-555-0104",
            "role": UserRole.COORDINATOR,
            "password": "coordinator123"
        },
        {
            "name": "David Brown",
            "email": "manager@daryanacouture.com",
            "phone": "+1-555-0105",
            "role": UserRole.MANAGER,
            "password": "manager123"
        }
    ]
    
    created_users = {}
    
    for user_data in users:
        password = user_data.pop("password")
        user = User(
            **user_data,
            hashed_password=hash_password(password)
        )
        await db.users.insert_one(user.dict())
        created_users[user_data["role"]] = user.id
        print(f"   Created {user_data['role']}: {user_data['name']} ({user_data['email']})")
    
    return created_users

async def seed_clients():
    """Create sample clients"""
    print("👤 Creating clients...")
    
    clients_data = [
        {
            "name": "Jessica Anderson",
            "phone": "+1-555-2001",
            "email": "jessica.anderson@email.com",
            "notes": "Previous bridal client, prefers classic styles",
            "preferences": "Loves lace details, ivory colors"
        },
        {
            "name": "Amanda Thompson",
            "phone": "+1-555-2002", 
            "email": "amanda.t@email.com",
            "notes": "Corporate events, needs professional attire",
            "preferences": "Modern cuts, dark colors"
        },
        {
            "name": "Lisa Martinez",
            "phone": "+1-555-2003",
            "email": "lisa.martinez@email.com",
            "notes": "Wedding in 3 months, budget conscious",
            "preferences": "Romantic, flowing fabrics"
        },
        {
            "name": "Rachel Kim",
            "phone": "+1-555-2004",
            "email": "rachel.kim@email.com",
            "notes": "High-end client, intricate work preferred",
            "preferences": "Detailed embroidery, luxury fabrics"
        },
        {
            "name": "Sophie Williams",
            "phone": "+1-555-2005",
            "email": "sophie.w@email.com",
            "notes": "Mother of the bride, elegant style",
            "preferences": "Modest necklines, rich colors"
        },
        {
            "name": "Victoria Davis",
            "phone": "+1-555-2006",
            "email": "victoria.davis@email.com",
            "notes": "Evening gown for gala event",
            "preferences": "Bold designs, dramatic silhouettes"
        },
        {
            "name": "Grace Taylor",
            "phone": "+1-555-2007",
            "email": "grace.taylor@email.com",
            "notes": "Repeat client, cocktail dress needed",
            "preferences": "Knee-length, sparkly accents"
        },
        {
            "name": "Olivia Johnson",
            "phone": "+1-555-2008",
            "email": "olivia.j@email.com",
            "notes": "Bridesmaid dresses for wedding party",
            "preferences": "Coordinated colors, comfortable fit"
        },
        {
            "name": "Emma Wilson",
            "phone": "+1-555-2009",
            "email": "emma.wilson@email.com",
            "notes": "Prom dress, teenager with specific requests",
            "preferences": "Trendy styles, bright colors"
        },
        {
            "name": "Isabella Garcia",
            "phone": "+1-555-2010",
            "email": "isabella.g@email.com",
            "notes": "Anniversary party, vintage-inspired",
            "preferences": "Retro cuts, classic fabrics"
        }
    ]
    
    created_clients = {}
    
    for client_data in clients_data:
        client = Client(**client_data)
        await db.clients.insert_one(client.dict())
        created_clients[client_data["name"]] = client.id
        print(f"   Created client: {client_data['name']}")
    
    return created_clients

async def seed_orders(users, clients):
    """Create sample orders"""
    print("📋 Creating orders...")
    
    # Get some user and client IDs
    designer_id = users[UserRole.DESIGNER]
    production_id = users[UserRole.PRODUCTION_LEAD]
    admin_id = users[UserRole.ADMIN]
    
    orders_data = [
        {
            "client_name": "Jessica Anderson",
            "title": "Ivory Lace Wedding Dress with Cathedral Train",
            "due_date": datetime.utcnow() + timedelta(days=45),
            "total_amount": 3500.00,
            "notes": "Intricate lace appliques, pearl buttons, hand-sewn beadwork. Cathedral length train with lace trim.",
            "status": OrderStatus.ACTIVE,
            "assigned_designer_id": designer_id,
            "assigned_production_lead_id": production_id
        },
        {
            "client_name": "Amanda Thompson", 
            "title": "Navy Blue Business Suit - 2 Piece",
            "due_date": datetime.utcnow() + timedelta(days=21),
            "total_amount": 1200.00,
            "notes": "Professional tailored suit for corporate presentations. Wool blend fabric.",
            "status": OrderStatus.ACTIVE,
            "assigned_designer_id": designer_id
        },
        {
            "client_name": "Lisa Martinez",
            "title": "Boho-Chic Wedding Dress with Flowing Sleeves", 
            "due_date": datetime.utcnow() + timedelta(days=60),
            "total_amount": 2800.00,
            "notes": "Flowing chiffon sleeves, floral lace details, relaxed fit. Beach wedding style.",
            "status": OrderStatus.ACTIVE,
            "assigned_designer_id": designer_id,
            "assigned_production_lead_id": production_id
        },
        {
            "client_name": "Rachel Kim",
            "title": "Emerald Green Evening Gown with Hand Embroidery",
            "due_date": datetime.utcnow() + timedelta(days=30),
            "total_amount": 4200.00,
            "notes": "Luxury silk fabric, intricate gold thread embroidery, crystal accents. High-end craftsmanship required.",
            "status": OrderStatus.AT_RISK,
            "assigned_designer_id": designer_id,
            "assigned_production_lead_id": production_id
        },
        {
            "client_name": "Sophie Williams",
            "title": "Dusty Rose Mother of Bride Dress",
            "due_date": datetime.utcnow() + timedelta(days=38),
            "total_amount": 1800.00,
            "notes": "Elegant A-line dress with modest neckline, three-quarter sleeves, knee-length.",
            "status": OrderStatus.ACTIVE,
            "assigned_designer_id": designer_id
        },
        {
            "client_name": "Victoria Davis",
            "title": "Black Dramatic Ball Gown for Charity Gala",
            "due_date": datetime.utcnow() + timedelta(days=25),
            "total_amount": 5500.00,
            "notes": "Voluminous skirt, off-shoulder design, dramatic train. High-impact silhouette for red carpet event.",
            "status": OrderStatus.AT_RISK,
            "assigned_designer_id": designer_id,
            "assigned_production_lead_id": production_id
        },
        {
            "client_name": "Grace Taylor",
            "title": "Sequined Cocktail Dress - Rose Gold",
            "due_date": datetime.utcnow() + timedelta(days=14),
            "total_amount": 950.00,
            "notes": "Short cocktail dress with rose gold sequins, fitted bodice, flared skirt.",
            "status": OrderStatus.ACTIVE
        },
        {
            "client_name": "Olivia Johnson",
            "title": "4 Bridesmaid Dresses - Sage Green",
            "due_date": datetime.utcnow() + timedelta(days=55),
            "total_amount": 2400.00,
            "notes": "Set of 4 matching bridesmaid dresses in sage green. Different sizes, same style.",
            "status": OrderStatus.ACTIVE,
            "assigned_designer_id": designer_id
        },
        {
            "client_name": "Emma Wilson",
            "title": "Purple Ombre Prom Dress with Sparkle",
            "due_date": datetime.utcnow() + timedelta(days=42),
            "total_amount": 1600.00,
            "notes": "Trendy ombre effect from deep purple to lavender, sparkly bodice, full skirt.",
            "status": OrderStatus.ACTIVE,
            "assigned_designer_id": designer_id
        },
        {
            "client_name": "Isabella Garcia",
            "title": "1950s Vintage-Inspired Swing Dress",
            "due_date": datetime.utcnow() + timedelta(days=28),
            "total_amount": 1100.00,
            "notes": "Retro polka dot print, fitted bodice, circle skirt, petticoat included.",
            "status": OrderStatus.ACTIVE
        },
        # Some completed orders for demo
        {
            "client_name": "Jessica Anderson",
            "title": "Cocktail Dress - Previous Order",
            "due_date": datetime.utcnow() - timedelta(days=30),
            "total_amount": 800.00,
            "notes": "Completed order from last month",
            "status": OrderStatus.COMPLETED
        },
        {
            "client_name": "Amanda Thompson",
            "title": "Formal Blazer - Previous Order", 
            "due_date": datetime.utcnow() - timedelta(days=20),
            "total_amount": 650.00,
            "notes": "Completed blazer order",
            "status": OrderStatus.COMPLETED
        }
    ]
    
    created_orders = []\n    
    for order_data in orders_data:\n        client_name = order_data.pop(\"client_name\")\n        client_id = clients[client_name]\n        \n        order = Order(\n            client_id=client_id,\n            created_by_user_id=admin_id,\n            **order_data\n        )\n        await db.orders.insert_one(order.dict())\n        created_orders.append(order)\n        \n        # Create production stages for each order\n        if order.status in [OrderStatus.ACTIVE, OrderStatus.AT_RISK]:\n            stages = [\"Cutting\", \"Embroidery\", \"Stitching\", \"Finishing\"]\n            for i, stage_name in enumerate(stages):\n                # Set some stages as in progress or done for demo\n                if i == 0 and \"Business Suit\" in order.title:\n                    status = ProductionStageStatus.DONE\n                    started_at = datetime.utcnow() - timedelta(days=3)\n                    completed_at = datetime.utcnow() - timedelta(days=1)\n                elif i == 1 and \"Business Suit\" in order.title:\n                    status = ProductionStageStatus.IN_PROGRESS\n                    started_at = datetime.utcnow() - timedelta(days=1)\n                    completed_at = None\n                elif \"Evening Gown\" in order.title and i <= 1:\n                    status = ProductionStageStatus.IN_PROGRESS if i == 1 else ProductionStageStatus.DONE\n                    started_at = datetime.utcnow() - timedelta(days=5-i)\n                    completed_at = datetime.utcnow() - timedelta(days=3-i) if status == ProductionStageStatus.DONE else None\n                else:\n                    status = ProductionStageStatus.NOT_STARTED\n                    started_at = None\n                    completed_at = None\n                \n                stage = ProductionStage(\n                    order_id=order.id,\n                    stage_name=stage_name,\n                    status=status,\n                    assigned_to_user_id=production_id if status != ProductionStageStatus.NOT_STARTED else None,\n                    started_at=started_at,\n                    completed_at=completed_at\n                )\n                await db.production_stages.insert_one(stage.dict())\n        \n        print(f\"   Created order: {order.title[:50]}... (${order.total_amount})\")\n    \n    return created_orders\n\nasync def seed_measurements(orders):\n    \"\"\"Create sample measurements for orders\"\"\"\n    print(\"📏 Creating measurements...\")\n    \n    # Sample measurement data\n    measurement_sets = [\n        {\"bust\": 36, \"waist\": 28, \"hips\": 38, \"shoulder\": 15, \"sleeve\": 24, \"length\": 42},\n        {\"bust\": 34, \"waist\": 26, \"hips\": 36, \"shoulder\": 14, \"sleeve\": 23, \"length\": 40},\n        {\"bust\": 38, \"waist\": 30, \"hips\": 40, \"shoulder\": 16, \"sleeve\": 25, \"length\": 44},\n        {\"bust\": 32, \"waist\": 24, \"hips\": 34, \"shoulder\": 13, \"sleeve\": 22, \"length\": 38}\n    ]\n    \n    designer_id = None\n    # Get designer ID from users\n    for order in orders[:8]:  # Add measurements to first 8 orders\n        if not designer_id:\n            # Get a user ID (we'll use the order creator)\n            designer_id = order.created_by_user_id\n            \n        measurements = measurement_sets[len([o for o in orders[:8] if o.id <= order.id]) % len(measurement_sets)]\n        \n        # Create initial measurement\n        measurement = MeasurementVersion(\n            order_id=order.id,\n            version_no=1,\n            values_json=measurements,\n            created_by_user_id=designer_id,\n            locked=False\n        )\n        await db.measurement_versions.insert_one(measurement.dict())\n        \n        # For some orders, create a second version with slight adjustments\n        if \"Wedding Dress\" in order.title or \"Evening Gown\" in order.title:\n            adjusted_measurements = measurements.copy()\n            adjusted_measurements[\"bust\"] += 0.5\n            adjusted_measurements[\"waist\"] -= 0.5\n            \n            measurement_v2 = MeasurementVersion(\n                order_id=order.id,\n                version_no=2,\n                values_json=adjusted_measurements,\n                created_by_user_id=designer_id,\n                locked=True\n            )\n            await db.measurement_versions.insert_one(measurement_v2.dict())\n            print(f\"   Created measurements v1 & v2 for order: {order.title[:30]}...\")\n        else:\n            print(f\"   Created measurements v1 for order: {order.title[:30]}...\")\n\nasync def seed_fittings(orders):\n    \"\"\"Create sample fittings\"\"\"\n    print(\"👗 Creating fittings...\")\n    \n    designer_id = orders[0].created_by_user_id if orders else None\n    \n    fitting_notes = [\n        \"First fitting went well. Minor adjustments needed to bodice.\",\n        \"Hemline needs to be raised by 2 inches. Sleeves fit perfectly.\",\n        \"Client loves the overall fit. Requested slightly looser waist.\",\n        \"Final fitting scheduled. Everything looks great!\",\n        \"Client requested changes to neckline design.\"\n    ]\n    \n    for i, order in enumerate(orders[:6]):  # Add fittings to first 6 orders\n        # Create 1-2 fittings per order\n        num_fittings = 1 if i % 3 == 0 else 2\n        \n        for j in range(num_fittings):\n            fitting = Fitting(\n                order_id=order.id,\n                fitting_date=datetime.utcnow() + timedelta(days=j*7 - 3),\n                notes_text=fitting_notes[i % len(fitting_notes)],\n                approval_status=ApprovalStatus.APPROVED if j > 0 else ApprovalStatus.PENDING,\n                created_by_user_id=designer_id\n            )\n            await db.fittings.insert_one(fitting.dict())\n        \n        print(f\"   Created {num_fittings} fitting(s) for: {order.title[:30]}...\")\n\nasync def seed_payments(orders):\n    \"\"\"Create sample payments\"\"\"\n    print(\"💳 Creating payments...\")\n    \n    coordinator_id = orders[0].created_by_user_id if orders else None\n    \n    for order in orders:\n        if order.total_amount and order.status != OrderStatus.COMPLETED:\n            # Create partial payment for most orders\n            payment_amount = order.total_amount * 0.5  # 50% deposit\n            \n            payment = Payment(\n                order_id=order.id,\n                amount=payment_amount,\n                paid_date=datetime.utcnow() - timedelta(days=10),\n                method=PaymentMethod.CARD,\n                reference_text=f\"Initial deposit for order {order.id[:8]}\",\n                created_by_user_id=coordinator_id\n            )\n            await db.payments.insert_one(payment.dict())\n            print(f\"   Created payment (${payment_amount:.2f}) for: {order.title[:30]}...\")\n        \n        elif order.status == OrderStatus.COMPLETED:\n            # Full payment for completed orders\n            payment = Payment(\n                order_id=order.id,\n                amount=order.total_amount,\n                paid_date=datetime.utcnow() - timedelta(days=25),\n                method=PaymentMethod.CASH,\n                reference_text=f\"Full payment for completed order\",\n                created_by_user_id=coordinator_id\n            )\n            await db.payments.insert_one(payment.dict())\n            print(f\"   Created full payment for completed order: {order.title[:30]}...\")\n\nasync def seed_deliveries(orders):\n    \"\"\"Create sample deliveries for completed orders\"\"\"\n    print(\"🚚 Creating deliveries...\")\n    \n    for order in orders:\n        if order.status == OrderStatus.COMPLETED:\n            delivery = Delivery(\n                order_id=order.id,\n                status=DeliveryStatus.DELIVERED,\n                delivery_date=datetime.utcnow() - timedelta(days=15),\n                notes_text=\"Successfully delivered to client. Client very satisfied with quality.\"\n            )\n            await db.deliveries.insert_one(delivery.dict())\n            print(f\"   Created delivery record for: {order.title[:30]}...\")\n        \n        elif \"Cocktail\" in order.title or \"Business Suit\" in order.title:\n            # Mark some orders as ready for delivery\n            delivery = Delivery(\n                order_id=order.id,\n                status=DeliveryStatus.READY,\n                notes_text=\"Order completed and ready for client pickup.\"\n            )\n            await db.deliveries.insert_one(delivery.dict())\n            print(f\"   Created ready delivery for: {order.title[:30]}...\")\n\nasync def main():\n    \"\"\"Main seeding function\"\"\"\n    print(\"🌱 Starting database seeding for Daryana Couture Ops...\\n\")\n    \n    try:\n        # Clear existing data\n        await clear_database()\n        print()\n        \n        # Seed data in order\n        users = await seed_users()\n        print()\n        \n        clients = await seed_clients() \n        print()\n        \n        orders = await seed_orders(users, clients)\n        print()\n        \n        await seed_measurements(orders)\n        print()\n        \n        await seed_fittings(orders)\n        print()\n        \n        await seed_payments(orders)\n        print()\n        \n        await seed_deliveries(orders)\n        print()\n        \n        print(\"✅ Database seeding completed successfully!\")\n        print(\"\\n🔑 Test Login Credentials:\")\n        print(\"   Admin: admin@daryanacouture.com / admin123\")\n        print(\"   Designer: designer@daryanacouture.com / designer123\")\n        print(\"   Production: production@daryanacouture.com / production123\")\n        print(\"   Coordinator: coordinator@daryanacouture.com / coordinator123\")\n        print(\"   Manager: manager@daryanacouture.com / manager123\")\n        \n    except Exception as e:\n        print(f\"❌ Error during seeding: {e}\")\n        import traceback\n        traceback.print_exc()\n\nif __name__ == \"__main__\":\n    asyncio.run(main())\n