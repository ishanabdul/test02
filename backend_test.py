#!/usr/bin/env python3
"""
Comprehensive Backend API Tests for Daryana Couture Ops
Tests all authentication, CRUD operations, role-based access control, and AI integration
"""

import requests
import json
import sys
from datetime import datetime, timedelta
from typing import Dict, List, Optional

# Backend URL from frontend .env
BASE_URL = "https://couture-ops.preview.emergentagent.com/api"

# Test credentials from seed data
TEST_USERS = {
    "admin": {"email": "admin@daryanacouture.com", "password": "admin123"},
    "designer": {"email": "designer@daryanacouture.com", "password": "designer123"},
    "production": {"email": "production@daryanacouture.com", "password": "production123"},
    "coordinator": {"email": "coordinator@daryanacouture.com", "password": "coordinator123"},
    "manager": {"email": "manager@daryanacouture.com", "password": "manager123"}
}

class CoutureAPITester:
    def __init__(self):
        self.tokens = {}
        self.users = {}
        self.test_results = []
        self.created_client_id = None
        self.created_order_id = None
        
    def log_test(self, test_name: str, success: bool, details: str = ""):
        """Log test result"""
        status = "✅ PASS" if success else "❌ FAIL"
        print(f"{status} {test_name}")
        if details:
            print(f"    {details}")
        self.test_results.append({
            "test": test_name,
            "success": success,
            "details": details
        })
        
    def make_request(self, method: str, endpoint: str, token: str = None, data: dict = None, params: dict = None):
        """Make HTTP request with proper headers"""
        url = f"{BASE_URL}{endpoint}"
        headers = {"Content-Type": "application/json"}
        
        if token:
            headers["Authorization"] = f"Bearer {token}"
            
        try:
            if method == "GET":
                response = requests.get(url, headers=headers, params=params, timeout=30)
            elif method == "POST":
                response = requests.post(url, headers=headers, json=data, timeout=30)
            elif method == "PUT":
                response = requests.put(url, headers=headers, json=data, timeout=30)
            elif method == "DELETE":
                response = requests.delete(url, headers=headers, timeout=30)
            else:
                raise ValueError(f"Unsupported method: {method}")
                
            return response
        except requests.exceptions.RequestException as e:
            print(f"Request failed: {e}")
            return None

    def test_authentication(self):
        """Test authentication for all user roles"""
        print("\n🔐 TESTING AUTHENTICATION")
        print("=" * 50)
        
        for role, credentials in TEST_USERS.items():
            response = self.make_request("POST", "/auth/login", data=credentials)
            
            if response and response.status_code == 200:
                data = response.json()
                if "access_token" in data and "user" in data:
                    self.tokens[role] = data["access_token"]
                    self.users[role] = data["user"]
                    self.log_test(f"Login as {role}", True, 
                                f"User: {data['user']['name']} ({data['user']['role']})")
                else:
                    self.log_test(f"Login as {role}", False, "Missing token or user data")
            else:
                error_msg = response.json().get("detail", "Unknown error") if response else "No response"
                self.log_test(f"Login as {role}", False, f"Status: {response.status_code if response else 'None'}, Error: {error_msg}")

    def test_jwt_validation(self):
        """Test JWT token validation"""
        print("\n🎫 TESTING JWT VALIDATION")
        print("=" * 50)
        
        # Test with valid token
        if "admin" in self.tokens:
            response = self.make_request("GET", "/dashboard", token=self.tokens["admin"])
            if response and response.status_code == 200:
                self.log_test("Valid JWT token", True, "Dashboard accessible with valid token")
            else:
                self.log_test("Valid JWT token", False, f"Status: {response.status_code if response else 'None'}")
        
        # Test with invalid token
        response = self.make_request("GET", "/dashboard", token="invalid_token_123")
        if response and response.status_code == 401:
            self.log_test("Invalid JWT token rejection", True, "Properly rejected invalid token")
        else:
            error_msg = response.json().get("detail", "Unknown error") if response else "No response"
            self.log_test("Invalid JWT token rejection", False, f"Status: {response.status_code if response else 'None'}, Error: {error_msg}")
        
        # Test without token
        response = self.make_request("GET", "/dashboard")
        if response and response.status_code == 403:
            self.log_test("No token rejection", True, "Properly rejected request without token")
        else:
            error_msg = response.json().get("detail", "Unknown error") if response else "No response"
            self.log_test("No token rejection", False, f"Status: {response.status_code if response else 'None'}, Error: {error_msg}")

    def test_dashboard_endpoints(self):
        """Test dashboard data retrieval for different roles"""
        print("\n📊 TESTING DASHBOARD ENDPOINTS")
        print("=" * 50)
        
        for role in ["admin", "designer", "production", "coordinator", "manager"]:
            if role in self.tokens:
                response = self.make_request("GET", "/dashboard", token=self.tokens[role])
                
                if response and response.status_code == 200:
                    data = response.json()
                    required_fields = ["today_fittings", "at_risk_orders", "overdue_stages", "stats"]
                    
                    if all(field in data for field in required_fields):
                        stats = data["stats"]
                        self.log_test(f"Dashboard for {role}", True, 
                                    f"Stats: {stats.get('active_orders', 0)} orders, {stats.get('total_clients', 0)} clients")
                    else:
                        missing = [f for f in required_fields if f not in data]
                        self.log_test(f"Dashboard for {role}", False, f"Missing fields: {missing}")
                else:
                    error_msg = response.json().get("detail", "Unknown error") if response else "No response"
                    self.log_test(f"Dashboard for {role}", False, f"Status: {response.status_code if response else 'None'}, Error: {error_msg}")

    def test_clients_crud(self):
        """Test client CRUD operations with role-based permissions"""
        print("\n👥 TESTING CLIENT CRUD OPERATIONS")
        print("=" * 50)
        
        # Test GET clients (all roles should have access)
        for role in ["admin", "designer", "coordinator"]:
            if role in self.tokens:
                response = self.make_request("GET", "/clients", token=self.tokens[role])
                
                if response and response.status_code == 200:
                    clients = response.json()
                    self.log_test(f"Get clients as {role}", True, f"Retrieved {len(clients)} clients")
                else:
                    self.log_test(f"Get clients as {role}", False, f"Status: {response.status_code if response else 'None'}")
        
        # Test POST client (admin, designer, coordinator should have access)
        test_client = {
            "name": "Test Client API",
            "phone": "+1-555-9999",
            "email": "testclient@example.com",
            "notes": "Created via API test",
            "preferences": "Modern styles, quick turnaround"
        }
        
        for role in ["admin", "designer", "coordinator"]:
            if role in self.tokens:
                response = self.make_request("POST", "/clients", token=self.tokens[role], data=test_client)
                
                if response and response.status_code == 200:
                    client_data = response.json()
                    if role == "admin":  # Store the first successful creation
                        self.created_client_id = client_data.get("id")
                    self.log_test(f"Create client as {role}", True, f"Client ID: {client_data.get('id', 'Unknown')}")
                else:
                    error_msg = response.json().get("detail", "Unknown error") if response else "No response"
                    self.log_test(f"Create client as {role}", False, f"Status: {response.status_code if response else 'None'}, Error: {error_msg}")
        
        # Test permission restriction for production and manager roles
        for role in ["production", "manager"]:
            if role in self.tokens:
                response = self.make_request("POST", "/clients", token=self.tokens[role], data=test_client)
                
                if response and response.status_code == 403:
                    self.log_test(f"Client creation restriction for {role}", True, "Properly blocked unauthorized role")
                else:
                    self.log_test(f"Client creation restriction for {role}", False, f"Status: {response.status_code if response else 'None'}")

    def test_orders_crud_with_ai(self):
        """Test order CRUD operations including AI analysis"""
        print("\n📋 TESTING ORDER CRUD WITH AI ANALYSIS")
        print("=" * 50)
        
        # Test GET orders
        if "admin" in self.tokens:
            response = self.make_request("GET", "/orders", token=self.tokens["admin"])
            
            if response and response.status_code == 200:
                orders = response.json()
                self.log_test("Get orders", True, f"Retrieved {len(orders)} orders")
                
                # Check for AI tags in existing orders
                ai_tagged_orders = [o for o in orders if o.get("ai_tags")]
                if ai_tagged_orders:
                    self.log_test("AI tags in existing orders", True, f"Found {len(ai_tagged_orders)} orders with AI tags")
                else:
                    self.log_test("AI tags in existing orders", False, "No orders found with AI tags")
            else:
                self.log_test("Get orders", False, f"Status: {response.status_code if response else 'None'}")
        
        # Test POST order with AI analysis (need a client ID)
        if self.created_client_id and "admin" in self.tokens:
            test_order = {
                "client_id": self.created_client_id,
                "title": "Urgent Bridal Gown with Heavy Beadwork and Embroidery",
                "due_date": (datetime.utcnow() + timedelta(days=21)).isoformat(),
                "total_amount": 5000.00,
                "notes": "Rush order for destination wedding. Intricate beadwork, hand-sewn pearls, cathedral train. Client is very particular about details."
            }
            
            response = self.make_request("POST", "/orders", token=self.tokens["admin"], data=test_order)
            
            if response and response.status_code == 200:
                order_data = response.json()
                self.created_order_id = order_data.get("id")
                
                # Check AI analysis results
                ai_tags = order_data.get("ai_tags", [])
                ai_risk_flag = order_data.get("ai_risk_flag", False)
                
                if ai_tags:
                    self.log_test("Order creation with AI analysis", True, 
                                f"AI Tags: {ai_tags}, Risk Flag: {ai_risk_flag}")
                else:
                    self.log_test("Order creation with AI analysis", False, "No AI tags generated")
            else:
                error_msg = response.json().get("detail", "Unknown error") if response else "No response"
                self.log_test("Order creation with AI analysis", False, f"Status: {response.status_code if response else 'None'}, Error: {error_msg}")

    def test_production_stages(self):
        """Test production stage operations"""
        print("\n🏭 TESTING PRODUCTION STAGE OPERATIONS")
        print("=" * 50)
        
        # Get production stages for the created order
        if self.created_order_id and "admin" in self.tokens:
            response = self.make_request("GET", f"/orders/{self.created_order_id}/stages", token=self.tokens["admin"])
            
            if response and response.status_code == 200:
                stages = response.json()
                self.log_test("Get production stages", True, f"Retrieved {len(stages)} stages")
                
                # Test updating stage status (admin and production_lead should have access)
                if stages:
                    stage_id = stages[0].get("id")
                    
                    for role in ["admin", "production"]:
                        if role in self.tokens and stage_id:
                            update_data = {"status": "In Progress"}
                            response = self.make_request("PUT", f"/stages/{stage_id}/status", 
                                                       token=self.tokens[role], data=update_data)
                            
                            if response and response.status_code == 200:
                                self.log_test(f"Update stage status as {role}", True, "Stage status updated successfully")
                            else:
                                error_msg = response.json().get("detail", "Unknown error") if response else "No response"
                                self.log_test(f"Update stage status as {role}", False, f"Status: {response.status_code if response else 'None'}, Error: {error_msg}")
                    
                    # Test permission restriction for other roles
                    for role in ["designer", "coordinator", "manager"]:
                        if role in self.tokens and stage_id:
                            update_data = {"status": "Done"}
                            response = self.make_request("PUT", f"/stages/{stage_id}/status", 
                                                       token=self.tokens[role], data=update_data)
                            
                            if response and response.status_code == 403:
                                self.log_test(f"Stage update restriction for {role}", True, "Properly blocked unauthorized role")
                            else:
                                self.log_test(f"Stage update restriction for {role}", False, f"Status: {response.status_code if response else 'None'}")
            else:
                self.log_test("Get production stages", False, f"Status: {response.status_code if response else 'None'}")

    def test_error_handling(self):
        """Test API error handling"""
        print("\n⚠️  TESTING ERROR HANDLING")
        print("=" * 50)
        
        if "admin" in self.tokens:
            # Test 404 errors
            response = self.make_request("GET", "/clients/nonexistent-id", token=self.tokens["admin"])
            if response and response.status_code == 404:
                self.log_test("404 error handling", True, "Properly returns 404 for nonexistent client")
            else:
                self.log_test("404 error handling", False, f"Status: {response.status_code if response else 'None'}")
            
            # Test invalid order creation
            invalid_order = {
                "client_id": "invalid-client-id",
                "title": "Test Order",
                "due_date": "invalid-date"
            }
            
            response = self.make_request("POST", "/orders", token=self.tokens["admin"], data=invalid_order)
            if response and response.status_code >= 400:
                self.log_test("Invalid data handling", True, f"Properly rejected invalid order data (Status: {response.status_code})")
            else:
                self.log_test("Invalid data handling", False, f"Status: {response.status_code if response else 'None'}")

    def test_api_root(self):
        """Test API root endpoint"""
        print("\n🏠 TESTING API ROOT")
        print("=" * 50)
        
        response = self.make_request("GET", "/")
        if response and response.status_code == 200:
            data = response.json()
            if "message" in data:
                self.log_test("API root endpoint", True, f"Message: {data['message']}")
            else:
                self.log_test("API root endpoint", False, "Missing message in response")
        else:
            self.log_test("API root endpoint", False, f"Status: {response.status_code if response else 'None'}")

    def run_all_tests(self):
        """Run all backend tests"""
        print("🧪 DARYANA COUTURE OPS - COMPREHENSIVE BACKEND API TESTING")
        print("=" * 70)
        print(f"Backend URL: {BASE_URL}")
        print(f"Testing {len(TEST_USERS)} user roles with full CRUD operations")
        print("=" * 70)
        
        # Run tests in logical order
        self.test_api_root()
        self.test_authentication()
        self.test_jwt_validation()
        self.test_dashboard_endpoints()
        self.test_clients_crud()
        self.test_orders_crud_with_ai()
        self.test_production_stages()
        self.test_error_handling()
        
        # Summary
        print("\n" + "=" * 70)
        print("📊 TEST SUMMARY")
        print("=" * 70)
        
        passed = sum(1 for result in self.test_results if result["success"])
        total = len(self.test_results)
        
        print(f"Total Tests: {total}")
        print(f"Passed: {passed}")
        print(f"Failed: {total - passed}")
        print(f"Success Rate: {(passed/total)*100:.1f}%")
        
        if total - passed > 0:
            print("\n❌ FAILED TESTS:")
            for result in self.test_results:
                if not result["success"]:
                    print(f"   • {result['test']}: {result['details']}")
        
        print("\n" + "=" * 70)
        return passed == total

def main():
    """Main test execution"""
    tester = CoutureAPITester()
    success = tester.run_all_tests()
    
    if success:
        print("🎉 ALL TESTS PASSED! Backend API is fully functional.")
        sys.exit(0)
    else:
        print("💥 SOME TESTS FAILED! Check the details above.")
        sys.exit(1)

if __name__ == "__main__":
    main()