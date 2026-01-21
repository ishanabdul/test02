from fastapi import FastAPI, APIRouter, HTTPException, Depends, status, UploadFile, File
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr
from typing import List, Optional, Dict, Any
from datetime import datetime, timedelta
from enum import Enum
import os
import logging
import uuid
import bcrypt
import jwt
import base64
import re
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from pathlib import Path
import json
from bson import ObjectId

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# JWT Settings
JWT_SECRET = "daryana-couture-secret-key-2025"
JWT_ALGORITHM = "HS256"
JWT_EXPIRATION_HOURS = 24 * 7  # 1 week

# Security
security = HTTPBearer()

# Create the main app
app = FastAPI(title="Daryana Couture Ops API - Complete Version")
api_router = APIRouter(prefix="/api")

# Enums
class UserRole(str, Enum):
    ADMIN = "Admin"
    DESIGNER = "Designer"
    PRODUCTION_LEAD = "Production Lead"
    COORDINATOR = "Coordinator"
    MANAGER = "Manager"

class OrderStatus(str, Enum):
    ACTIVE = "Active"
    AT_RISK = "At Risk"
    COMPLETED = "Completed"
    ON_HOLD = "On Hold"

class ApprovalStatus(str, Enum):
    PENDING = "Pending"
    APPROVED = "Approved"
    REVISION = "Revision"

class ProductionStageStatus(str, Enum):
    NOT_STARTED = "Not Started"
    IN_PROGRESS = "In Progress"
    DONE = "Done"

class PaymentMethod(str, Enum):
    CASH = "Cash"
    CARD = "Card"
    TRANSFER = "Transfer"
    OTHER = "Other"

class DeliveryStatus(str, Enum):
    NOT_READY = "Not Ready"
    READY = "Ready"
    DELIVERED = "Delivered"

class NotificationType(str, Enum):
    ORDER_CREATED = "order_created"
    STAGE_UPDATED = "stage_updated"
    PAYMENT_RECEIVED = "payment_received"
    ORDER_AT_RISK = "order_at_risk"
    FITTING_SCHEDULED = "fitting_scheduled"

# Database Models
class User(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    email: EmailStr
    phone: str
    role: UserRole
    hashed_password: str
    created_at: datetime = Field(default_factory=datetime.utcnow)
    active: bool = True
    avatar_url: Optional[str] = None

class Client(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    phone: str
    email: Optional[EmailStr] = None
    notes: Optional[str] = None
    preferences: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
    total_orders: int = 0
    total_spent: float = 0.0

class Order(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_id: str
    title: str
    description: Optional[str] = None
    due_date: datetime
    status: OrderStatus = OrderStatus.ACTIVE
    tags: List[str] = Field(default_factory=list)
    assigned_designer_id: Optional[str] = None
    assigned_production_lead_id: Optional[str] = None
    total_amount: Optional[float] = None
    paid_amount: float = 0.0
    notes: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
    created_by_user_id: str
    ai_risk_flag: bool = False
    ai_tags: List[str] = Field(default_factory=list)
    priority: str = "Medium"  # High, Medium, Low

class MeasurementVersion(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    version_no: int
    values_json: Dict[str, Any]
    created_by_user_id: str
    created_at: datetime = Field(default_factory=datetime.utcnow)
    locked: bool = False
    notes: Optional[str] = None

class Fitting(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    fitting_date: datetime
    notes_text: Optional[str] = None
    notes_audio_base64: Optional[str] = None
    approval_status: ApprovalStatus = ApprovalStatus.PENDING
    created_by_user_id: str
    created_at: datetime = Field(default_factory=datetime.utcnow)
    photos: List[str] = Field(default_factory=list)  # Base64 images

class ProductionStage(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    stage_name: str
    status: ProductionStageStatus = ProductionStageStatus.NOT_STARTED
    assigned_to_user_id: Optional[str] = None
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    blocker_note: Optional[str] = None
    estimated_hours: Optional[int] = None
    actual_hours: Optional[int] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)

class Payment(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    amount: float
    paid_date: datetime
    method: PaymentMethod
    reference_text: Optional[str] = None
    created_by_user_id: str
    created_at: datetime = Field(default_factory=datetime.utcnow)
    receipt_image: Optional[str] = None  # Base64

class Delivery(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    status: DeliveryStatus = DeliveryStatus.NOT_READY
    delivery_date: Optional[datetime] = None
    notes_text: Optional[str] = None
    proof_images: List[str] = Field(default_factory=list)  # Base64 images
    recipient_name: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)

class Attachment(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    entity_type: str
    entity_id: str
    file_data: str  # Base64
    file_type: str
    file_name: str
    uploaded_by_user_id: str
    uploaded_at: datetime = Field(default_factory=datetime.utcnow)

class Notification(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    type: NotificationType
    title: str
    message: str
    data: Optional[Dict] = None
    read: bool = False
    created_at: datetime = Field(default_factory=datetime.utcnow)

# Request Models
class UserCreate(BaseModel):
    name: str
    email: EmailStr
    phone: str
    role: UserRole
    password: str

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class ClientCreate(BaseModel):
    name: str
    phone: str
    email: Optional[EmailStr] = None
    notes: Optional[str] = None
    preferences: Optional[str] = None

class OrderCreate(BaseModel):
    client_id: str
    title: str
    description: Optional[str] = None
    due_date: datetime
    assigned_designer_id: Optional[str] = None
    assigned_production_lead_id: Optional[str] = None
    total_amount: Optional[float] = None
    notes: Optional[str] = None
    priority: str = "Medium"

class MeasurementCreate(BaseModel):
    order_id: str
    values_json: Dict[str, Any]
    notes: Optional[str] = None

class FittingCreate(BaseModel):
    order_id: str
    fitting_date: datetime
    notes_text: Optional[str] = None
    notes_audio_base64: Optional[str] = None

class PaymentCreate(BaseModel):
    order_id: str
    amount: float
    method: PaymentMethod
    reference_text: Optional[str] = None
    receipt_image: Optional[str] = None

class StageUpdate(BaseModel):
    status: ProductionStageStatus
    blocker_note: Optional[str] = None
    estimated_hours: Optional[int] = None
    actual_hours: Optional[int] = None

# Response Models
class UserResponse(BaseModel):
    id: str
    name: str
    email: str
    phone: str
    role: UserRole
    created_at: datetime
    active: bool

class LoginResponse(BaseModel):
    access_token: str
    token_type: str
    user: UserResponse

class DashboardResponse(BaseModel):
    today_fittings: List[Dict]
    at_risk_orders: List[Dict]
    overdue_stages: List[Dict]
    recent_payments: List[Dict]
    stats: Dict[str, int]
    notifications: List[Dict]

class OrderDetailResponse(BaseModel):
    order: Order
    client: Client
    measurements: List[MeasurementVersion]
    fittings: List[Fitting]
    production_stages: List[ProductionStage]
    payments: List[Payment]
    delivery: Optional[Delivery]
    attachments: List[Attachment]
    balance_due: float

class ReportResponse(BaseModel):
    title: str
    period: str
    data: Dict[str, Any]
    generated_at: datetime

# Utility Functions
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')

def verify_password(password: str, hashed: str) -> bool:
    return bcrypt.checkpw(password.encode('utf-8'), hashed.encode('utf-8'))

def create_access_token(data: dict) -> str:
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(hours=JWT_EXPIRATION_HOURS)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, JWT_SECRET, algorithm=JWT_ALGORITHM)

def decode_access_token(token: str) -> dict:
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")

async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    token = credentials.credentials
    payload = decode_access_token(token)
    user_id = payload.get("sub")
    
    user_data = await db.users.find_one({"id": user_id})
    if not user_data:
        raise HTTPException(status_code=401, detail="User not found")
    
    return User(**user_data)

def check_permissions(required_roles: List[UserRole]):
    def permission_dependency(current_user: User = Depends(get_current_user)):
        if current_user.role not in required_roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return current_user
    return permission_dependency

async def create_notification(user_id: str, notification_type: NotificationType, title: str, message: str, data: Dict = None):
    notification = Notification(
        user_id=user_id,
        type=notification_type,
        title=title,
        message=message,
        data=data or {}
    )
    await db.notifications.insert_one(notification.model_dump())

async def send_email_notification(to_email: str, subject: str, body: str):
    """Send email notification (placeholder - implement with your email service)"""
    try:
        # This would be replaced with actual email service
        print(f"EMAIL TO: {to_email}")
        print(f"SUBJECT: {subject}")
        print(f"BODY: {body}")
        return True
    except Exception as e:
        print(f"Email sending failed: {e}")
        return False

# AI Integration Functions
async def analyze_order_with_ai(order_title: str, notes: str = "", description: str = "") -> Dict[str, Any]:
    """Analyze order with AI for tags and risk assessment"""
    try:
        # Mock AI response for now since API key needs to be fixed
        mock_tags = []
        risk_level = "medium"
        
        # Simple keyword analysis
        text = f"{order_title} {notes} {description}".lower()
        
        if any(word in text for word in ["wedding", "bridal", "bride"]):
            mock_tags.append("Bridal")
            risk_level = "high"
        
        if any(word in text for word in ["rush", "urgent", "asap", "quickly"]):
            mock_tags.append("Rush")
            risk_level = "high"
        
        if any(word in text for word in ["embroidery", "beadwork", "intricate", "detailed"]):
            mock_tags.append("Heavy Work")
        
        if any(word in text for word in ["repeat", "returning", "previous"]):
            mock_tags.append("Repeat Client")
        
        if any(word in text for word in ["formal", "evening", "gala"]):
            mock_tags.append("Formal")
        
        buffer_days = 2 if risk_level == "high" else 1
        
        return {
            "tags": mock_tags,
            "risk_level": risk_level,
            "buffer_days": buffer_days,
            "reasoning": f"Analysis based on keywords. Risk: {risk_level}. Suggested buffer: {buffer_days} days."
        }
    except Exception as e:
        logging.error(f"AI analysis failed: {e}")
        return {"tags": [], "risk_level": "medium", "buffer_days": 2, "reasoning": "AI analysis unavailable"}

# Authentication Routes
@api_router.post("/auth/login", response_model=LoginResponse)
async def login(user_credentials: UserLogin):
    user_data = await db.users.find_one({"email": user_credentials.email})
    if not user_data or not verify_password(user_credentials.password, user_data["hashed_password"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    
    if not user_data["active"]:
        raise HTTPException(status_code=401, detail="Account is deactivated")
    
    access_token = create_access_token(data={"sub": user_data["id"]})
    user = UserResponse(**user_data)
    
    return LoginResponse(
        access_token=access_token,
        token_type="bearer",
        user=user
    )

@api_router.post("/auth/register", response_model=UserResponse)
async def register(user_data: UserCreate, current_user: User = Depends(check_permissions([UserRole.ADMIN]))):
    existing_user = await db.users.find_one({"email": user_data.email})
    if existing_user:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    hashed_password = hash_password(user_data.password)
    user = User(
        name=user_data.name,
        email=user_data.email,
        phone=user_data.phone,
        role=user_data.role,
        hashed_password=hashed_password
    )
    
    await db.users.insert_one(user.model_dump())
    return UserResponse(**user.model_dump())

# Dashboard Routes
@api_router.get("/dashboard", response_model=DashboardResponse)
async def get_dashboard(current_user: User = Depends(get_current_user)):
    today = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    tomorrow = today + timedelta(days=1)
    
    # Today's fittings
    fittings_cursor = db.fittings.find({
        "fitting_date": {"$gte": today, "$lt": tomorrow}
    })
    today_fittings = await fittings_cursor.to_list(100)
    
    # At-risk orders
    at_risk_cursor = db.orders.find({
        "$or": [
            {"status": OrderStatus.AT_RISK},
            {"ai_risk_flag": True}
        ]
    })
    at_risk_orders = await at_risk_cursor.to_list(100)
    
    # Overdue stages
    week_ago = datetime.utcnow() - timedelta(days=7)
    overdue_cursor = db.production_stages.find({
        "status": ProductionStageStatus.IN_PROGRESS,
        "started_at": {"$lt": week_ago}
    })
    overdue_stages = await overdue_cursor.to_list(100)
    
    # Recent payments
    payments_cursor = db.payments.find().sort("created_at", -1).limit(5)
    recent_payments = await payments_cursor.to_list(5)
    
    # Notifications
    notifications_cursor = db.notifications.find({
        "user_id": current_user.id,
        "read": False
    }).sort("created_at", -1).limit(10)
    notifications = await notifications_cursor.to_list(10)
    
    # Stats
    total_orders = await db.orders.count_documents({"status": {"$ne": OrderStatus.COMPLETED}})
    total_clients = await db.clients.count_documents({})
    completed_orders = await db.orders.count_documents({"status": OrderStatus.COMPLETED})
    
    return DashboardResponse(
        today_fittings=[{**fitting, "_id": str(fitting.get("_id", ""))} for fitting in today_fittings],
        at_risk_orders=[{**order, "_id": str(order.get("_id", ""))} for order in at_risk_orders],
        overdue_stages=[{**stage, "_id": str(stage.get("_id", ""))} for stage in overdue_stages],
        recent_payments=[{**payment, "_id": str(payment.get("_id", ""))} for payment in recent_payments],
        notifications=[{**notif, "_id": str(notif.get("_id", ""))} for notif in notifications],
        stats={
            "active_orders": total_orders,
            "total_clients": total_clients,
            "completed_orders": completed_orders,
            "today_fittings": len(today_fittings),
            "at_risk_orders": len(at_risk_orders),
            "unread_notifications": len(notifications)
        }
    )

# Client Routes
@api_router.post("/clients", response_model=Client)
async def create_client(
    client_data: ClientCreate,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.DESIGNER, UserRole.COORDINATOR]))
):
    client = Client(**client_data.model_dump())
    await db.clients.insert_one(client.model_dump())
    
    # Create notification for team
    await create_notification(
        current_user.id,
        NotificationType.ORDER_CREATED,
        "New Client Added",
        f"Client {client.name} has been added to the system"
    )
    
    return client

@api_router.get("/clients", response_model=List[Client])
async def get_clients(current_user: User = Depends(get_current_user)):
    clients_cursor = db.clients.find().sort("name", 1)
    clients = await clients_cursor.to_list(1000)
    return [Client(**client) for client in clients]

@api_router.get("/clients/{client_id}", response_model=Client)
async def get_client(client_id: str, current_user: User = Depends(get_current_user)):
    client_data = await db.clients.find_one({"id": client_id})
    if not client_data:
        raise HTTPException(status_code=404, detail="Client not found")
    return Client(**client_data)

@api_router.get("/clients/{client_id}/orders")
async def get_client_orders(client_id: str, current_user: User = Depends(get_current_user)):
    orders_cursor = db.orders.find({"client_id": client_id}).sort("created_at", -1)
    orders = await orders_cursor.to_list(100)
    return [Order(**order) for order in orders]

# Order Routes
@api_router.post("/orders", response_model=Order)
async def create_order(
    order_data: OrderCreate,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.DESIGNER, UserRole.COORDINATOR]))
):
    # AI analysis
    ai_analysis = await analyze_order_with_ai(
        order_data.title, 
        order_data.notes or "", 
        order_data.description or ""
    )
    
    order = Order(
        **order_data.model_dump(),
        created_by_user_id=current_user.id,
        ai_tags=ai_analysis.get("tags", []),
        ai_risk_flag=ai_analysis.get("risk_level") == "high"
    )
    
    await db.orders.insert_one(order.model_dump())
    
    # Create default production stages
    stages = ["Pattern Making", "Cutting", "Embroidery", "Stitching", "Finishing", "Quality Check"]
    for i, stage_name in enumerate(stages):
        stage = ProductionStage(
            order_id=order.id,
            stage_name=stage_name,
            estimated_hours=8 + (i * 4)  # Estimated hours
        )
        await db.production_stages.insert_one(stage.model_dump())
    
    # Create initial delivery record
    delivery = Delivery(order_id=order.id)
    await db.deliveries.insert_one(delivery.model_dump())
    
    # Update client statistics
    await db.clients.update_one(
        {"id": order_data.client_id},
        {"$inc": {"total_orders": 1}}
    )
    
    # Create notifications for assigned team members
    if order_data.assigned_designer_id:
        await create_notification(
            order_data.assigned_designer_id,
            NotificationType.ORDER_CREATED,
            "New Order Assigned",
            f"You have been assigned to order: {order.title}"
        )
    
    if order_data.assigned_production_lead_id:
        await create_notification(
            order_data.assigned_production_lead_id,
            NotificationType.ORDER_CREATED,
            "New Production Order",
            f"New order ready for production: {order.title}"
        )
    
    return order

@api_router.get("/orders", response_model=List[Order])
async def get_orders(
    status: Optional[str] = None,
    client_id: Optional[str] = None,
    assigned_to_me: bool = False,
    current_user: User = Depends(get_current_user)
):
    query = {}
    if status:
        query["status"] = status
    if client_id:
        query["client_id"] = client_id
    if assigned_to_me:
        query["$or"] = [
            {"assigned_designer_id": current_user.id},
            {"assigned_production_lead_id": current_user.id}
        ]
    
    orders_cursor = db.orders.find(query).sort("created_at", -1)
    orders = await orders_cursor.to_list(1000)
    return [Order(**order) for order in orders]

@api_router.get("/orders/{order_id}", response_model=OrderDetailResponse)
async def get_order_details(order_id: str, current_user: User = Depends(get_current_user)):
    # Get order
    order_data = await db.orders.find_one({"id": order_id})
    if not order_data:
        raise HTTPException(status_code=404, detail="Order not found")
    order = Order(**order_data)
    
    # Get client
    client_data = await db.clients.find_one({"id": order.client_id})
    client = Client(**client_data) if client_data else None
    
    # Get measurements
    measurements_cursor = db.measurement_versions.find({"order_id": order_id}).sort("version_no", -1)
    measurements = [MeasurementVersion(**m) for m in await measurements_cursor.to_list(100)]
    
    # Get fittings
    fittings_cursor = db.fittings.find({"order_id": order_id}).sort("fitting_date", -1)
    fittings = [Fitting(**f) for f in await fittings_cursor.to_list(100)]
    
    # Get production stages
    stages_cursor = db.production_stages.find({"order_id": order_id}).sort("created_at", 1)
    stages = [ProductionStage(**s) for s in await stages_cursor.to_list(100)]
    
    # Get payments
    payments_cursor = db.payments.find({"order_id": order_id}).sort("paid_date", -1)
    payments = [Payment(**p) for p in await payments_cursor.to_list(100)]
    
    # Get delivery
    delivery_data = await db.deliveries.find_one({"order_id": order_id})
    delivery = Delivery(**delivery_data) if delivery_data else None
    
    # Get attachments
    attachments_cursor = db.attachments.find({"entity_id": order_id})
    attachments = [Attachment(**a) for a in await attachments_cursor.to_list(100)]
    
    # Calculate balance
    total_paid = sum(p.amount for p in payments)
    balance_due = (order.total_amount or 0) - total_paid
    
    return OrderDetailResponse(
        order=order,
        client=client,
        measurements=measurements,
        fittings=fittings,
        production_stages=stages,
        payments=payments,
        delivery=delivery,
        attachments=attachments,
        balance_due=balance_due
    )

# Production Stage Routes
@api_router.get("/orders/{order_id}/stages", response_model=List[ProductionStage])
async def get_order_stages(order_id: str, current_user: User = Depends(get_current_user)):
    stages_cursor = db.production_stages.find({"order_id": order_id}).sort("created_at", 1)
    stages = await stages_cursor.to_list(100)
    return [ProductionStage(**stage) for stage in stages]

@api_router.put("/stages/{stage_id}/status")
async def update_stage_status(
    stage_id: str,
    stage_update: StageUpdate,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.PRODUCTION_LEAD]))
):
    update_data = stage_update.model_dump(exclude_none=True)
    
    if stage_update.status == ProductionStageStatus.IN_PROGRESS:
        update_data["started_at"] = datetime.utcnow()
        update_data["assigned_to_user_id"] = current_user.id
    elif stage_update.status == ProductionStageStatus.DONE:
        update_data["completed_at"] = datetime.utcnow()
    
    result = await db.production_stages.update_one(
        {"id": stage_id},
        {"$set": update_data}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Stage not found")
    
    # Get stage info for notification
    stage_data = await db.production_stages.find_one({"id": stage_id})
    if stage_data:
        order_data = await db.orders.find_one({"id": stage_data["order_id"]})
        if order_data:
            # Notify designer and admin
            if order_data.get("assigned_designer_id"):
                await create_notification(
                    order_data["assigned_designer_id"],
                    NotificationType.STAGE_UPDATED,
                    "Stage Updated",
                    f"Stage {stage_data['stage_name']} is now {stage_update.status} for order {order_data['title']}"
                )
    
    return {"message": "Stage updated successfully"}

# Measurements Routes
@api_router.post("/measurements", response_model=MeasurementVersion)
async def create_measurement(
    measurement_data: MeasurementCreate,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.DESIGNER]))
):
    # Get next version number
    existing_count = await db.measurement_versions.count_documents({"order_id": measurement_data.order_id})
    
    measurement = MeasurementVersion(
        **measurement_data.model_dump(),
        version_no=existing_count + 1,
        created_by_user_id=current_user.id
    )
    
    await db.measurement_versions.insert_one(measurement.model_dump())
    return measurement

@api_router.get("/orders/{order_id}/measurements", response_model=List[MeasurementVersion])
async def get_order_measurements(order_id: str, current_user: User = Depends(get_current_user)):
    measurements_cursor = db.measurement_versions.find({"order_id": order_id}).sort("version_no", -1)
    measurements = await measurements_cursor.to_list(100)
    return [MeasurementVersion(**m) for m in measurements]

@api_router.put("/measurements/{measurement_id}/lock")
async def lock_measurement(
    measurement_id: str,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.DESIGNER]))
):
    result = await db.measurement_versions.update_one(
        {"id": measurement_id},
        {"$set": {"locked": True}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Measurement not found")
    
    return {"message": "Measurement locked successfully"}

# Fittings Routes
@api_router.post("/fittings", response_model=Fitting)
async def create_fitting(
    fitting_data: FittingCreate,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.DESIGNER]))
):
    fitting = Fitting(
        **fitting_data.model_dump(),
        created_by_user_id=current_user.id
    )
    
    await db.fittings.insert_one(fitting.model_dump())
    
    # Notify production team
    order_data = await db.orders.find_one({"id": fitting_data.order_id})
    if order_data and order_data.get("assigned_production_lead_id"):
        await create_notification(
            order_data["assigned_production_lead_id"],
            NotificationType.FITTING_SCHEDULED,
            "Fitting Scheduled",
            f"Fitting scheduled for order {order_data['title']} on {fitting.fitting_date.strftime('%Y-%m-%d %H:%M')}"
        )
    
    return fitting

@api_router.get("/orders/{order_id}/fittings", response_model=List[Fitting])
async def get_order_fittings(order_id: str, current_user: User = Depends(get_current_user)):
    fittings_cursor = db.fittings.find({"order_id": order_id}).sort("fitting_date", -1)
    fittings = await fittings_cursor.to_list(100)
    return [Fitting(**f) for f in fittings]

@api_router.put("/fittings/{fitting_id}/approval")
async def update_fitting_approval(
    fitting_id: str,
    approval_status: ApprovalStatus,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.DESIGNER]))
):
    result = await db.fittings.update_one(
        {"id": fitting_id},
        {"$set": {"approval_status": approval_status}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Fitting not found")
    
    return {"message": "Fitting approval updated successfully"}

# Payments Routes
@api_router.post("/payments", response_model=Payment)
async def create_payment(
    payment_data: PaymentCreate,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.COORDINATOR]))
):
    payment = Payment(
        **payment_data.model_dump(),
        created_by_user_id=current_user.id
    )
    
    await db.payments.insert_one(payment.model_dump())
    
    # Update order paid amount
    await db.orders.update_one(
        {"id": payment_data.order_id},
        {"$inc": {"paid_amount": payment_data.amount}}
    )
    
    # Update client total spent
    order_data = await db.orders.find_one({"id": payment_data.order_id})
    if order_data:
        await db.clients.update_one(
            {"id": order_data["client_id"]},
            {"$inc": {"total_spent": payment_data.amount}}
        )
    
    # Notify team about payment
    if order_data:
        await create_notification(
            current_user.id,
            NotificationType.PAYMENT_RECEIVED,
            "Payment Received",
            f"Payment of ${payment_data.amount} received for order {order_data['title']}"
        )
    
    return payment

@api_router.get("/orders/{order_id}/payments", response_model=List[Payment])
async def get_order_payments(order_id: str, current_user: User = Depends(get_current_user)):
    payments_cursor = db.payments.find({"order_id": order_id}).sort("paid_date", -1)
    payments = await payments_cursor.to_list(100)
    return [Payment(**p) for p in payments]

# Delivery Routes
@api_router.get("/orders/{order_id}/delivery", response_model=Delivery)
async def get_order_delivery(order_id: str, current_user: User = Depends(get_current_user)):
    delivery_data = await db.deliveries.find_one({"order_id": order_id})
    if not delivery_data:
        raise HTTPException(status_code=404, detail="Delivery not found")
    return Delivery(**delivery_data)

@api_router.put("/deliveries/{delivery_id}/status")
async def update_delivery_status(
    delivery_id: str,
    status: DeliveryStatus,
    notes: Optional[str] = None,
    recipient_name: Optional[str] = None,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.COORDINATOR]))
):
    update_data = {"status": status}
    
    if status == DeliveryStatus.DELIVERED:
        update_data["delivery_date"] = datetime.utcnow()
        if recipient_name:
            update_data["recipient_name"] = recipient_name
    
    if notes:
        update_data["notes_text"] = notes
    
    result = await db.deliveries.update_one(
        {"id": delivery_id},
        {"$set": update_data}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Delivery not found")
    
    # Update order status if delivered
    if status == DeliveryStatus.DELIVERED:
        delivery_data = await db.deliveries.find_one({"id": delivery_id})
        if delivery_data:
            await db.orders.update_one(
                {"id": delivery_data["order_id"]},
                {"$set": {"status": OrderStatus.COMPLETED}}
            )
    
    return {"message": "Delivery status updated successfully"}

# File Upload Routes
@api_router.post("/attachments")
async def upload_attachment(
    entity_type: str,
    entity_id: str,
    file_data: str,  # Base64
    file_type: str,
    file_name: str,
    current_user: User = Depends(get_current_user)
):
    attachment = Attachment(
        entity_type=entity_type,
        entity_id=entity_id,
        file_data=file_data,
        file_type=file_type,
        file_name=file_name,
        uploaded_by_user_id=current_user.id
    )
    
    await db.attachments.insert_one(attachment.model_dump())
    return {"message": "File uploaded successfully", "attachment_id": attachment.id}

@api_router.get("/attachments/{entity_type}/{entity_id}")
async def get_attachments(entity_type: str, entity_id: str, current_user: User = Depends(get_current_user)):
    attachments_cursor = db.attachments.find({
        "entity_type": entity_type,
        "entity_id": entity_id
    })
    attachments = await attachments_cursor.to_list(100)
    return [Attachment(**a) for a in attachments]

# Notifications Routes
@api_router.get("/notifications")
async def get_notifications(current_user: User = Depends(get_current_user)):
    notifications_cursor = db.notifications.find({"user_id": current_user.id}).sort("created_at", -1).limit(50)
    notifications = await notifications_cursor.to_list(50)
    return [Notification(**n) for n in notifications]

@api_router.put("/notifications/{notification_id}/read")
async def mark_notification_read(notification_id: str, current_user: User = Depends(get_current_user)):
    result = await db.notifications.update_one(
        {"id": notification_id, "user_id": current_user.id},
        {"$set": {"read": True}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    
    return {"message": "Notification marked as read"}

@api_router.put("/notifications/mark-all-read")
async def mark_all_notifications_read(current_user: User = Depends(get_current_user)):
    await db.notifications.update_many(
        {"user_id": current_user.id, "read": False},
        {"$set": {"read": True}}
    )
    
    return {"message": "All notifications marked as read"}

# Reports Routes
@api_router.get("/reports/monthly", response_model=ReportResponse)
async def get_monthly_report(
    year: int,
    month: int,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.MANAGER]))
):
    start_date = datetime(year, month, 1)
    if month == 12:
        end_date = datetime(year + 1, 1, 1)
    else:
        end_date = datetime(year, month + 1, 1)
    
    # Orders stats
    total_orders = await db.orders.count_documents({
        "created_at": {"$gte": start_date, "$lt": end_date}
    })
    
    completed_orders = await db.orders.count_documents({
        "created_at": {"$gte": start_date, "$lt": end_date},
        "status": OrderStatus.COMPLETED
    })
    
    # Revenue
    payments_cursor = db.payments.find({
        "paid_date": {"$gte": start_date, "$lt": end_date}
    })
    payments = await payments_cursor.to_list(1000)
    total_revenue = sum(p["amount"] for p in payments)
    
    # Top clients
    client_revenue = {}
    for payment in payments:
        order_data = await db.orders.find_one({"id": payment["order_id"]})
        if order_data:
            client_id = order_data["client_id"]
            client_revenue[client_id] = client_revenue.get(client_id, 0) + payment["amount"]
    
    top_clients = sorted(client_revenue.items(), key=lambda x: x[1], reverse=True)[:5]
    
    report_data = {
        "period": f"{year}-{month:02d}",
        "orders": {
            "total": total_orders,
            "completed": completed_orders,
            "completion_rate": (completed_orders / total_orders * 100) if total_orders > 0 else 0
        },
        "revenue": {
            "total": total_revenue,
            "average_per_order": (total_revenue / total_orders) if total_orders > 0 else 0
        },
        "top_clients": top_clients
    }
    
    return ReportResponse(
        title="Monthly Business Report",
        period=f"{year}-{month:02d}",
        data=report_data,
        generated_at=datetime.utcnow()
    )

@api_router.get("/reports/production", response_model=ReportResponse)
async def get_production_report(
    start_date: datetime,
    end_date: datetime,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.MANAGER, UserRole.PRODUCTION_LEAD]))
):
    # Production stage analysis
    stages_cursor = db.production_stages.find({
        "completed_at": {"$gte": start_date, "$lt": end_date}
    })
    stages = await stages_cursor.to_list(1000)
    
    stage_stats = {}
    for stage in stages:
        stage_name = stage["stage_name"]
        if stage_name not in stage_stats:
            stage_stats[stage_name] = {"count": 0, "total_hours": 0, "average_hours": 0}
        
        stage_stats[stage_name]["count"] += 1
        if stage.get("actual_hours"):
            stage_stats[stage_name]["total_hours"] += stage["actual_hours"]
    
    # Calculate averages
    for stage_name, stats in stage_stats.items():
        if stats["count"] > 0:
            stats["average_hours"] = stats["total_hours"] / stats["count"]
    
    report_data = {
        "period": f"{start_date.strftime('%Y-%m-%d')} to {end_date.strftime('%Y-%m-%d')}",
        "stages_completed": len(stages),
        "stage_breakdown": stage_stats,
        "efficiency_metrics": {
            "average_stage_completion_time": sum(s["average_hours"] for s in stage_stats.values()) / len(stage_stats) if stage_stats else 0
        }
    }
    
    return ReportResponse(
        title="Production Performance Report",
        period=f"{start_date.strftime('%Y-%m-%d')} to {end_date.strftime('%Y-%m-%d')}",
        data=report_data,
        generated_at=datetime.utcnow()
    )

# Users Management Routes
@api_router.get("/users", response_model=List[UserResponse])
async def get_users(current_user: User = Depends(check_permissions([UserRole.ADMIN]))):
    users_cursor = db.users.find({"active": True}).sort("name", 1)
    users = await users_cursor.to_list(100)
    return [UserResponse(**user) for user in users]

@api_router.put("/users/{user_id}/role")
async def update_user_role(
    user_id: str,
    role: UserRole,
    current_user: User = Depends(check_permissions([UserRole.ADMIN]))
):
    result = await db.users.update_one(
        {"id": user_id},
        {"$set": {"role": role}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    
    return {"message": "User role updated successfully"}

# Health check
@api_router.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "timestamp": datetime.utcnow(),
        "version": "2.0.0",
        "features": [
            "Authentication", "Orders", "Clients", "Production", 
            "Measurements", "Fittings", "Payments", "Delivery", 
            "Notifications", "Reports", "File Uploads"
        ]
    }

# Include router
app.include_router(api_router)

# Add CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()