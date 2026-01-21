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
        }
    ]
    
    created_orders = []
    
    for order_data in orders_data:
        client_name = order_data.pop("client_name")
        client_id = clients[client_name]
        
        order = Order(
            client_id=client_id,
            created_by_user_id=admin_id,
            **order_data
        )
        await db.orders.insert_one(order.dict())
        created_orders.append(order)
        
        # Create production stages for each order
        if order.status in [OrderStatus.ACTIVE, OrderStatus.AT_RISK]:
            stages = ["Cutting", "Embroidery", "Stitching", "Finishing"]
            for i, stage_name in enumerate(stages):
                stage = ProductionStage(
                    order_id=order.id,
                    stage_name=stage_name,
                    assigned_to_user_id=production_id if i < 2 else None
                )
                await db.production_stages.insert_one(stage.dict())
        
        print(f"   Created order: {order.title[:50]}... (${order.total_amount})")
    
    return created_orders

async def main():
    """Main seeding function"""
    print("🌱 Starting database seeding for Daryana Couture Ops...\\n")
    
    try:
        # Clear existing data
        await clear_database()
        print()
        
        # Seed data in order
        users = await seed_users()
        print()
        
        clients = await seed_clients() 
        print()
        
        orders = await seed_orders(users, clients)
        print()
        
        print("✅ Database seeding completed successfully!")
        print("\\n🔑 Test Login Credentials:")
        print("   Admin: admin@daryanacouture.com / admin123")
        print("   Designer: designer@daryanacouture.com / designer123")
        print("   Production: production@daryanacouture.com / production123")
        print("   Coordinator: coordinator@daryanacouture.com / coordinator123")
        print("   Manager: manager@daryanacouture.com / manager123")
        
    except Exception as e:
        print(f"❌ Error during seeding: {e}")
        import traceback
        traceback.print_exc()

if __name__ == "__main__":
    asyncio.run(main())